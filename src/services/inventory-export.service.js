import "dotenv/config";

import ExcelJS from "exceljs";

import {
  getWooCommerceProducts,
  getWooCommerceVariations,
} from "../clients/woocommerce.client.js";

/**
 * Tên chi nhánh phải giống chính xác
 * tên chi nhánh trong SAPO.
 */
const branchName = String(
  process.env.SAPO_EXPORT_BRANCH_NAME ||
    "Chi nhánh 1",
).trim();

/**
 * Vị trí lưu kho mặc định.
 *
 * Có thể để trống.
 * Ví dụ: A-K6
 */
const defaultStorageLocation = String(
  process.env.SAPO_EXPORT_STORAGE_LOCATION ||
    "",
).trim();

const exportConcurrency = Math.min(
  Math.max(
    Number(
      process.env
        .WOO_INVENTORY_EXPORT_CONCURRENCY ||
        2,
    ) || 2,
    1,
  ),
  5,
);

/**
 * ========================================
 * HELPER CHUNG
 * ========================================
 */

function extractItems(result) {
  if (Array.isArray(result)) {
    return result;
  }

  const candidates = [
    result?.products,
    result?.variations,
    result?.items,
    result?.data,
    result?.data?.products,
    result?.data?.variations,
    result?.data?.items,
  ];

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate;
    }
  }

  return [];
}

function normalizeNumber(value) {
  if (
    value === undefined ||
    value === null ||
    value === "" ||
    typeof value === "boolean"
  ) {
    return null;
  }

  const numericValue =
    Number(value);

  return Number.isFinite(
    numericValue,
  )
    ? numericValue
    : null;
}

function normalizeBoolean(
  value,
  defaultValue = null,
) {
  if (
    value === undefined ||
    value === null ||
    value === ""
  ) {
    return defaultValue;
  }

  if (
    value === true ||
    value === false
  ) {
    return value;
  }

  const normalizedValue =
    String(value)
      .trim()
      .toLowerCase();

  if (
    [
      "true",
      "1",
      "yes",
      "on",
    ].includes(
      normalizedValue,
    )
  ) {
    return true;
  }

  if (
    [
      "false",
      "0",
      "no",
      "off",
    ].includes(
      normalizedValue,
    )
  ) {
    return false;
  }

  return defaultValue;
}

function normalizeSku(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

/**
 * Lấy số tồn WooCommerce.
 *
 * Không tự ép sản phẩm không quản lý tồn
 * về 0 để tránh nhập sai tồn SAPO.
 */
function getWooCommerceStock(
  item,
) {
  const candidates = [
    item?.stock_quantity,
    item?.inventory_quantity,
    item?.inventory?.quantity,
    item?.inventory?.stockQuantity,
  ];

  for (const candidate of candidates) {
    const quantity =
      normalizeNumber(candidate);

    if (quantity !== null) {
      return quantity;
    }
  }

  const manageStock =
    normalizeBoolean(
      item?.manage_stock ??
        item?.manageStock ??
        item?.inventory?.managed ??
        item?.inventory?.manageStock,
      null,
    );

  const stockStatus =
    String(
      item?.stock_status ??
        item?.stockStatus ??
        item?.inventory?.stockStatus ??
        item?.inventory?.status ??
        "",
    )
      .trim()
      .toLowerCase();

  /**
   * Khi WooCommerce xác nhận có quản lý tồn
   * và sản phẩm hết hàng, có thể xuất 0.
   */
  if (
    manageStock === true &&
    stockStatus === "outofstock"
  ) {
    return 0;
  }

  /**
   * Không quản lý tồn hoặc không có số lượng:
   * để trống cột tồn kho.
   */
  return null;
}

/**
 * Tạo tên phiên bản sản phẩm.
 */
function buildVariationName(
  product,
  variation,
) {
  const productName =
    String(
      product?.name ||
        "Sản phẩm",
    ).trim();

  const attributes =
    Array.isArray(
      variation?.attributes,
    )
      ? variation.attributes
      : [];

  const attributeText =
    attributes
      .map((attribute) =>
        String(
          attribute?.option ??
            attribute?.value ??
            "",
        ).trim(),
      )
      .filter(Boolean)
      .join(" / ");

  if (attributeText) {
    return `${productName} - ${attributeText}`;
  }

  const variationName =
    String(
      variation?.name || "",
    ).trim();

  return (
    variationName ||
    productName
  );
}

/**
 * Chạy giới hạn số tác vụ song song.
 */
async function mapWithConcurrency(
  items,
  concurrency,
  callback,
) {
  if (
    !Array.isArray(items) ||
    items.length === 0
  ) {
    return [];
  }

  const results =
    new Array(items.length);

  let nextIndex = 0;

  async function worker() {
    while (
      nextIndex < items.length
    ) {
      const currentIndex =
        nextIndex;

      nextIndex += 1;

      results[currentIndex] =
        await callback(
          items[currentIndex],
          currentIndex,
        );
    }
  }

  const workerCount =
    Math.min(
      Math.max(
        Number(concurrency) ||
          1,
        1,
      ),
      items.length,
    );

  await Promise.all(
    Array.from(
      {
        length:
          workerCount,
      },
      () => worker(),
    ),
  );

  return results;
}

/**
 * ========================================
 * ĐỌC TOÀN BỘ SẢN PHẨM WORDPRESS
 * ========================================
 */

async function getAllWooCommerceProducts({
  status = "publish",
  perPage = 100,
  maxPages = 1000,
} = {}) {
  const products = [];

  for (
    let page = 1;
    page <= maxPages;
    page += 1
  ) {
    const result =
      await getWooCommerceProducts({
        page,
        perPage,
        status,
      });

    const pageProducts =
      extractItems(result);

    if (
      pageProducts.length === 0
    ) {
      break;
    }

    products.push(
      ...pageProducts,
    );

    if (
      pageProducts.length <
      perPage
    ) {
      break;
    }
  }

  return products;
}

/**
 * ========================================
 * CHUYỂN SẢN PHẨM THÀNH DÒNG EXCEL
 * ========================================
 */

async function buildInventoryRows(
  products,
) {
  const groupedRows =
    await mapWithConcurrency(
      products,
      exportConcurrency,
      async (product) => {
        const productId =
          String(
            product?.id || "",
          ).trim();

        const isVariable =
          product?.type ===
            "variable" ||
          (
            Array.isArray(
              product?.variations,
            ) &&
            product.variations
              .length > 0
          );

        /**
         * Sản phẩm đơn.
         */
        if (!isVariable) {
          return [
            {
              wooProductId:
                productId,

              wooVariantId:
                null,

              name:
                String(
                  product?.name ||
                    "Không có tên",
                ).trim(),

              sku:
                String(
                  product?.sku ||
                    "",
                ).trim(),

              stockQuantity:
                getWooCommerceStock(
                  product,
                ),

              type:
                "simple",
            },
          ];
        }

        /**
         * Sản phẩm biến thể.
         */
        try {
          const variationsResult =
            await getWooCommerceVariations(
              productId,
            );

          const variations =
            extractItems(
              variationsResult,
            );

          if (
            variations.length === 0
          ) {
            return [
              {
                wooProductId:
                  productId,

                wooVariantId:
                  null,

                name:
                  String(
                    product?.name ||
                      "Không có tên",
                  ).trim(),

                sku:
                  String(
                    product?.sku ||
                      "",
                  ).trim(),

                stockQuantity:
                  getWooCommerceStock(
                    product,
                  ),

                type:
                  "variable",
              },
            ];
          }

          return variations.map(
            (variation) => ({
              wooProductId:
                productId,

              wooVariantId:
                variation?.id !==
                  undefined &&
                variation?.id !==
                  null
                  ? String(
                      variation.id,
                    )
                  : null,

              name:
                buildVariationName(
                  product,
                  variation,
                ),

              sku:
                String(
                  variation?.sku ||
                    "",
                ).trim(),

              stockQuantity:
                getWooCommerceStock(
                  variation,
                ),

              type:
                "variation",
            }),
          );
        } catch (error) {
          console.error(
            `Không thể tải biến thể WooCommerce Product ID ${productId}:`,
            error?.message ||
              error,
          );

          return [
            {
              wooProductId:
                productId,

              wooVariantId:
                null,

              name:
                String(
                  product?.name ||
                    "Không có tên",
                ).trim(),

              sku:
                String(
                  product?.sku ||
                    "",
                ).trim(),

              stockQuantity:
                getWooCommerceStock(
                  product,
                ),

              type:
                "variable",

              loadError:
                error?.message ||
                "Không thể tải biến thể",
            },
          ];
        }
      },
    );

  return groupedRows.flat();
}

/**
 * ========================================
 * STYLE EXCEL
 * ========================================
 */

const thinBorder = {
  top: {
    style: "thin",
    color: {
      argb: "FF000000",
    },
  },

  left: {
    style: "thin",
    color: {
      argb: "FF000000",
    },
  },

  bottom: {
    style: "thin",
    color: {
      argb: "FF000000",
    },
  },

  right: {
    style: "thin",
    color: {
      argb: "FF000000",
    },
  },
};

function styleRangeBorder(
  worksheet,
  fromRow,
  toRow,
  fromColumn,
  toColumn,
) {
  for (
    let rowNumber = fromRow;
    rowNumber <= toRow;
    rowNumber += 1
  ) {
    const row =
      worksheet.getRow(
        rowNumber,
      );

    for (
      let columnNumber =
        fromColumn;
      columnNumber <=
      toColumn;
      columnNumber += 1
    ) {
      const cell =
        row.getCell(
          columnNumber,
        );

      cell.border =
        thinBorder;

      cell.alignment = {
        vertical:
          "middle",
      };
    }
  }
}

/**
 * ========================================
 * TẠO FILE EXCEL
 * ========================================
 */

export async function buildWordPressInventoryExport({
  status = "publish",
} = {}) {
  if (!branchName) {
    throw new Error(
      "Thiếu SAPO_EXPORT_BRANCH_NAME trong file .env",
    );
  }

  const products =
    await getAllWooCommerceProducts({
      status:
        String(
          status || "publish",
        ).trim(),
    });

  const rawRows =
    await buildInventoryRows(
      products,
    );

  const rows = [];
  const usedSkus =
    new Set();

  let skippedNoSku = 0;
  let skippedDuplicateSku = 0;
  let blankStock = 0;

  for (const item of rawRows) {
    const sku =
      String(
        item?.sku || "",
      ).trim();

    if (!sku) {
      skippedNoSku += 1;
      continue;
    }

    const normalizedSku =
      normalizeSku(sku);

    if (
      usedSkus.has(
        normalizedSku,
      )
    ) {
      skippedDuplicateSku +=
        1;

      continue;
    }

    usedSkus.add(
      normalizedSku,
    );

    if (
      item.stockQuantity ===
      null
    ) {
      blankStock += 1;
    }

    rows.push({
      ...item,
      sku,
    });
  }

  const workbook =
    new ExcelJS.Workbook();

  workbook.creator =
    "wordpress-sapo-sync";

  workbook.lastModifiedBy =
    "wordpress-sapo-sync";

  workbook.created =
    new Date();

  workbook.modified =
    new Date();

  const worksheet =
    workbook.addWorksheet(
      "Sheet1",
    );

  worksheet.properties.defaultRowHeight =
    15;

  /**
   * Độ rộng cột giống file mẫu.
   */
  worksheet.columns = [
    {
      key: "name",
      width: 64,
    },
    {
      key: "sku",
      width: 25,
    },
    {
      key: "lot",
      width: 25,
    },
    {
      key: "manufacturedAt",
      width: 16,
    },
    {
      key: "expiresAt",
      width: 15,
    },
    {
      key: "stock",
      width: 19,
    },
    {
      key: "storageLocation",
      width: 22,
    },
  ];

  /**
   * Dòng 1: tiêu đề.
   */
  worksheet.getCell(
    "A1",
  ).value =
    "Cập nhật tồn kho phiên bản sản phẩm";

  worksheet.getCell(
    "A1",
  ).font = {
    name: "Calibri",
    size: 24,
    bold: true,
    color: {
      argb: "FF000000",
    },
  };

  worksheet.getRow(
    1,
  ).height = 36;

  /**
   * Dòng 2 để trống giống file mẫu.
   */

  /**
   * Dòng 3: tên chi nhánh.
   */
  worksheet.mergeCells(
    "F3:G3",
  );

  worksheet.getCell(
    "F3",
  ).value =
    branchName;

  worksheet.getCell(
    "F3",
  ).font = {
    name: "Calibri",
    size: 11,
    bold: true,
  };

  worksheet.getCell(
    "F3",
  ).alignment = {
    horizontal:
      "center",

    vertical:
      "middle",
  };

  worksheet.getCell(
    "F3",
  ).note =
    "Nhập tên chi nhánh theo đúng tên cửa hàng đặt trên SAPO.";

  /**
   * Dòng 4: tiêu đề cột.
   */
  const headers = [
    "Tên phiên bản sản phẩm",
    "SKU*",
    "Mã lô",
    "Ngày sản xuất",
    "Hạn sử dụng",
    "Tồn kho",
    "Vị trí lưu kho",
  ];

  worksheet.getRow(
    4,
  ).values =
    headers;

  worksheet.getRow(
    4,
  ).font = {
    name: "Calibri",
    size: 11,
    bold: true,
  };

  worksheet.getRow(
    4,
  ).height = 22;

  worksheet.getCell(
    "A4",
  ).note =
    "Trường không bắt buộc. Điền tên sản phẩm và tên phiên bản để dễ theo dõi.";

  worksheet.getCell(
    "B4",
  ).note =
    "Trường bắt buộc để định danh sản phẩm cần sửa. Nếu nhiều sản phẩm trùng SKU, SAPO có thể cập nhật sản phẩm được tạo sớm nhất.";

  worksheet.getCell(
    "C4",
  ).note =
    "Nếu sản phẩm có quản lý lô - hạn sử dụng thì nhập mã lô. Sản phẩm không quản lý lô thì để trống.";

  worksheet.getCell(
    "D4",
  ).note =
    "Ngày sản xuất của lô. Định dạng dd/mm/yyyy.";

  worksheet.getCell(
    "E4",
  ).note =
    "Hạn sử dụng của lô. Định dạng dd/mm/yyyy.";

  worksheet.getCell(
    "F4",
  ).note =
    "Số tồn sẽ ghi đè lên tồn hiện tại trên SAPO.";

  worksheet.getCell(
    "G4",
  ).note =
    "Vị trí lưu kho. Có thể để trống. Ví dụ: A-K6 hoặc A-D10-K456.";

  /**
   * Ghi dữ liệu từ dòng 5.
   */
  for (const item of rows) {
    worksheet.addRow([
      item.name,
      item.sku,

      /**
       * WordPress hiện không có dữ liệu lô.
       */
      "",

      /**
       * Ngày sản xuất.
       */
      null,

      /**
       * Hạn sử dụng.
       */
      null,

      /**
       * Null được để trống,
       * không tự ép về 0.
       */
      item.stockQuantity,

      defaultStorageLocation,
    ]);
  }

  const lastRow =
    Math.max(
      worksheet.rowCount,
      4,
    );

  styleRangeBorder(
    worksheet,
    3,
    lastRow,
    1,
    7,
  );

  /**
   * Format cột SKU và mã lô thành Text,
   * tránh Excel đổi mã SKU thành số.
   */
  worksheet.getColumn(
    2,
  ).numFmt = "@";

  worksheet.getColumn(
    3,
  ).numFmt = "@";

  worksheet.getColumn(
    4,
  ).numFmt =
    "dd/mm/yyyy";

  worksheet.getColumn(
    5,
  ).numFmt =
    "dd/mm/yyyy";

  worksheet.getColumn(
    6,
  ).numFmt = "0";

  /**
   * Cho phép xuống dòng tên dài.
   */
  worksheet.getColumn(
    1,
  ).alignment = {
    vertical:
      "middle",

    wrapText:
      true,
  };

  /**
   * Không bật filter vì file mẫu
   * cũng không có AutoFilter.
   */
  worksheet.pageSetup = {
    orientation:
      "landscape",

    fitToPage:
      true,

    fitToWidth:
      1,

    fitToHeight:
      0,
  };

  const rawBuffer =
    await workbook.xlsx
      .writeBuffer();

  const buffer =
    Buffer.from(
      rawBuffer,
    );

  const currentDate =
    new Date()
      .toISOString()
      .slice(0, 10);

  return {
    buffer,

    fileName:
      `wordpress-inventory-sapo-${currentDate}.xlsx`,

    stats: {
      wooProducts:
        products.length,

      rawRows:
        rawRows.length,

      exportedRows:
        rows.length,

      skippedNoSku,

      skippedDuplicateSku,

      blankStock,

      branchName,
    },
  };
}

export default {
  buildWordPressInventoryExport,
};