import "dotenv/config";

import prisma from "../config/database.js";

import {
  getWooCommerceProducts,
  getWooCommerceVariations,
} from "../clients/woocommerce.client.js";

import {
  getSapoProducts,
} from "../clients/sapo.client.js";

/**
 * URL trang quản trị sản phẩm SAPO.
 *
 * Ví dụ trong .env:
 *
 * SAPO_ADMIN_PRODUCT_URL_TEMPLATE=https://ten-cua-hang.mysapo.net/admin/products/{id}
 */
const sapoAdminProductUrlTemplate =
  String(
    process.env
      .SAPO_ADMIN_PRODUCT_URL_TEMPLATE ||
      "",
  ).trim();

/**
 * ========================================
 * HELPER CHUNG
 * ========================================
 */

/**
 * Lấy mảng dữ liệu từ nhiều dạng response.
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

/**
 * Chuẩn hóa SKU.
 */
function normalizeSku(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

/**
 * Chuyển giá trị sang số.
 *
 * Trả về null khi không hợp lệ.
 * Số 0 vẫn được giữ.
 */
function normalizeNumber(value) {
  if (
    value === undefined ||
    value === null ||
    value === "" ||
    typeof value === "boolean"
  ) {
    return null;
  }

  const numericValue = Number(value);

  return Number.isFinite(numericValue)
    ? numericValue
    : null;
}

/**
 * Chuyển giá trị sang boolean.
 */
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

  const normalizedValue = String(value)
    .trim()
    .toLowerCase();

  if (
    [
      "true",
      "1",
      "yes",
      "on",
    ].includes(normalizedValue)
  ) {
    return true;
  }

  if (
    [
      "false",
      "0",
      "no",
      "off",
    ].includes(normalizedValue)
  ) {
    return false;
  }

  return defaultValue;
}

/**
 * ========================================
 * GIÁ WOOCOMMERCE
 * ========================================
 */

function getWooCommercePrice(item) {
  const candidates = [
    item?.price,
    item?.sale_price,
    item?.regular_price,

    item?.prices?.sellingPrice,
    item?.prices?.currentPrice,
    item?.prices?.salePrice,
    item?.prices?.regularPrice,
  ];

  for (const candidate of candidates) {
    const price =
      normalizeNumber(candidate);

    if (price !== null) {
      return price;
    }
  }

  return null;
}

/**
 * ========================================
 * GIÁ SAPO
 * ========================================
 */

function getSapoPrice(item) {
  const candidates = [
    item?.price,
    item?.retail_price,
    item?.sale_price,
    item?.selling_price,
    item?.variant_price,

    item?.prices?.retail_price,
    item?.prices?.price,
    item?.prices?.sellingPrice,
  ];

  for (const candidate of candidates) {
    const price =
      normalizeNumber(candidate);

    if (price !== null) {
      return price;
    }
  }

  return null;
}

/**
 * ========================================
 * TỒN KHO WOOCOMMERCE
 * ========================================
 */

function getWooCommerceStock(item) {
  const candidates = [
    item?.stock_quantity,
    item?.inventory_quantity,

    item?.inventory?.quantity,
    item?.inventory?.stockQuantity,
  ];

  let quantity = null;

  for (const candidate of candidates) {
    const normalizedValue =
      normalizeNumber(candidate);

    if (normalizedValue !== null) {
      quantity = normalizedValue;
      break;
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
    item?.stock_status ||
    item?.stockStatus ||
    item?.inventory?.stockStatus ||
    item?.inventory?.status ||
    null;

  /**
   * Chỉ suy ra tồn 0 khi:
   * - Có quản lý tồn;
   * - Trạng thái là hết hàng;
   * - API chưa trả số lượng.
   */
  if (
    quantity === null &&
    manageStock === true &&
    stockStatus === "outofstock"
  ) {
    quantity = 0;
  }

  return {
    quantity,
    status: stockStatus,
    manageStock,
  };
}

/**
 * ========================================
 * TỒN KHO SAPO
 * ========================================
 */

/**
 * Lấy số lượng từ một record tồn kho SAPO.
 *
 * Không sử dụng trường "quantity" chung chung
 * vì trường đó có thể không phải tồn thực tế.
 */
function getSapoInventoryRecordQuantity(
  record,
) {
  if (!record) {
    return null;
  }

  const candidates = [
    record?.available,
    record?.available_quantity,
    record?.availableQuantity,

    record?.inventory_quantity,
    record?.inventoryQuantity,

    record?.stock_quantity,
    record?.stockQuantity,

    record?.on_hand,
    record?.onHand,

    record?.actual_quantity,
    record?.actualQuantity,

    record?.balance,
    record?.available_stock,
    record?.availableStock,
  ];

  for (const candidate of candidates) {
    const normalizedValue =
      normalizeNumber(candidate);

    if (normalizedValue !== null) {
      return normalizedValue;
    }
  }

  return null;
}

/**
 * Cộng tồn từ danh sách kho SAPO.
 */
function sumSapoInventoryList(items) {
  if (
    !Array.isArray(items) ||
    items.length === 0
  ) {
    return null;
  }

  let total = 0;
  let found = false;

  for (const item of items) {
    const quantity =
      getSapoInventoryRecordQuantity(
        item,
      );

    if (quantity !== null) {
      total += quantity;
      found = true;
    }
  }

  return found
    ? total
    : null;
}

/**
 * Lấy tồn kho SAPO.
 *
 * Thứ tự ưu tiên:
 * 1. Danh sách tồn theo kho.
 * 2. Object tồn kho lồng bên trong.
 * 3. Trường tồn trực tiếp đáng tin cậy.
 *
 * Không sử dụng item.quantity.
 */
function getSapoStock(item) {
  if (!item) {
    return null;
  }

  /**
   * Ưu tiên danh sách tồn theo kho.
   */
  const inventoryLists = [
    item?.inventories,
    item?.inventory_levels,
    item?.inventoryLevels,

    item?.stock_levels,
    item?.stockLevels,

    item?.location_inventories,
    item?.locationInventories,

    item?.inventory_balances,
    item?.inventoryBalances,

    item?.locations,
    item?.warehouses,
  ];

  for (const inventoryList of inventoryLists) {
    const total =
      sumSapoInventoryList(
        inventoryList,
      );

    if (total !== null) {
      return total;
    }
  }

  /**
   * Kiểm tra object tồn kho lồng bên trong.
   */
  const nestedInventoryObjects = [
    item?.inventory,
    item?.stock,
    item?.inventory_summary,
    item?.inventorySummary,
  ];

  for (
    const inventoryObject of
    nestedInventoryObjects
  ) {
    const quantity =
      getSapoInventoryRecordQuantity(
        inventoryObject,
      );

    if (quantity !== null) {
      return quantity;
    }
  }

  /**
   * Cuối cùng mới kiểm tra trực tiếp trên item.
   */
  return getSapoInventoryRecordQuantity(
    item,
  );
}

/**
 * ========================================
 * SAPO PRODUCT HELPERS
 * ========================================
 */

function getSapoVariants(product) {
  const candidates = [
    product?.variants,
    product?.product_variants,
    product?.data?.variants,
    product?.data?.product_variants,
  ];

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate;
    }
  }

  return [];
}

function getSapoProductId(product) {
  return (
    product?.id ??
    product?.product_id ??
    product?._id ??
    null
  );
}

function getSapoVariantId(variant) {
  return (
    variant?.id ??
    variant?.variant_id ??
    variant?._id ??
    null
  );
}

/**
 * ========================================
 * WOOCOMMERCE HELPERS
 * ========================================
 */

function buildVariationName(
  product,
  variation,
) {
  const attributes =
    Array.isArray(
      variation?.attributes,
    )
      ? variation.attributes
      : [];

  const attributeText = attributes
    .map((attribute) =>
      String(
        attribute?.option ??
          attribute?.value ??
          "",
      ).trim(),
    )
    .filter(Boolean)
    .join(" / ");

  if (!attributeText) {
    return (
      product?.name ||
      "Không có tên"
    );
  }

  return `${
    product?.name ||
    "Sản phẩm"
  } - ${attributeText}`;
}

/**
 * ========================================
 * LINK SẢN PHẨM
 * ========================================
 */

function buildSapoProductUrl(
  productId,
) {
  const normalizedProductId =
    String(
      productId || "",
    ).trim();

  if (!normalizedProductId) {
    return null;
  }

  if (
    sapoAdminProductUrlTemplate
  ) {
    if (
      sapoAdminProductUrlTemplate.includes(
        "{id}",
      )
    ) {
      return sapoAdminProductUrlTemplate.replace(
        "{id}",
        encodeURIComponent(
          normalizedProductId,
        ),
      );
    }

    return `${
      sapoAdminProductUrlTemplate.replace(
        /\/+$/,
        "",
      )
    }/${encodeURIComponent(
      normalizedProductId,
    )}`;
  }

  return `/api/sapo/products/${encodeURIComponent(
    normalizedProductId,
  )}`;
}

/**
 * ========================================
 * CONCURRENCY
 * ========================================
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
        Number(concurrency) || 1,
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
 * LẤY TOÀN BỘ WOOCOMMERCE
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
 * LẤY TOÀN BỘ SAPO
 * ========================================
 */

async function getAllSapoProducts({
  limit = 250,
  maxPages = 1000,
} = {}) {
  const products = [];

  for (
    let page = 1;
    page <= maxPages;
    page += 1
  ) {
    const result =
      await getSapoProducts({
        page,
        limit,
      });

    const pageProducts =
      Array.isArray(
        result?.products,
      )
        ? result.products
        : [];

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
      limit
    ) {
      break;
    }
  }

  return products;
}

/**
 * ========================================
 * INDEX SAPO THEO SKU
 * ========================================
 */

function buildSapoSkuIndex(
  sapoProducts,
) {
  const index = new Map();

  for (const product of sapoProducts) {
    const sapoProductId =
      getSapoProductId(product);

    const variants =
      getSapoVariants(product);

    /**
     * Sản phẩm có biến thể.
     */
    for (const variant of variants) {
      const sku =
        String(
          variant?.sku || "",
        ).trim();

      const normalizedSku =
        normalizeSku(sku);

      if (!normalizedSku) {
        continue;
      }

      if (
        index.has(
          normalizedSku,
        )
      ) {
        continue;
      }

      const sapoVariantId =
        getSapoVariantId(
          variant,
        );

      /**
       * Quan trọng:
       * Không lấy tồn product làm fallback
       * cho từng variant.
       *
       * Nếu variant không có tồn thật,
       * trả về null thay vì gán 0 sai.
       */
      const variantStock =
        getSapoStock(
          variant,
        );

      index.set(
        normalizedSku,
        {
          sku,

          sapoProductId:
            sapoProductId !==
              null &&
            sapoProductId !==
              undefined
              ? String(
                  sapoProductId,
                )
              : null,

          sapoVariantId:
            sapoVariantId !==
              null &&
            sapoVariantId !==
              undefined
              ? String(
                  sapoVariantId,
                )
              : null,

          productName:
            product?.name ||
            product?.title ||
            null,

          price:
            getSapoPrice(
              variant,
            ) ??
            getSapoPrice(
              product,
            ),

          stockQuantity:
            variantStock,

          rawProduct:
            product,

          rawVariant:
            variant,
        },
      );
    }

    /**
     * Sản phẩm đơn có SKU trực tiếp trên product.
     */
    const productSku =
      String(
        product?.sku || "",
      ).trim();

    const normalizedProductSku =
      normalizeSku(
        productSku,
      );

    if (
      normalizedProductSku &&
      !index.has(
        normalizedProductSku,
      )
    ) {
      index.set(
        normalizedProductSku,
        {
          sku:
            productSku,

          sapoProductId:
            sapoProductId !==
              null &&
            sapoProductId !==
              undefined
              ? String(
                  sapoProductId,
                )
              : null,

          sapoVariantId:
            null,

          productName:
            product?.name ||
            product?.title ||
            null,

          price:
            getSapoPrice(
              product,
            ),

          stockQuantity:
            getSapoStock(
              product,
            ),

          rawProduct:
            product,

          rawVariant:
            null,
        },
      );
    }
  }

  return index;
}

/**
 * ========================================
 * CHUYỂN WOOCOMMERCE THÀNH TỪNG SKU
 * ========================================
 */

async function buildWooCommerceRows(
  products,
) {
  const productRows =
    await mapWithConcurrency(
      products,
      2,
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
          const wooStock =
            getWooCommerceStock(
              product,
            );

          return [
            {
              wooProductId:
                productId,

              wooVariantId:
                null,

              name:
                product?.name ||
                "Không có tên",

              type:
                product?.type ||
                "simple",

              sku:
                String(
                  product?.sku ||
                    "",
                ).trim() ||
                null,

              wooPrice:
                getWooCommercePrice(
                  product,
                ),

              wooStockQuantity:
                wooStock.quantity,

              wooStockStatus:
                wooStock.status,

              wooManageStock:
                wooStock.manageStock,

              image:
                product?.images?.[0]
                  ?.src ||
                null,

              permalink:
                product?.permalink ||
                null,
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
            const wooStock =
              getWooCommerceStock(
                product,
              );

            return [
              {
                wooProductId:
                  productId,

                wooVariantId:
                  null,

                name:
                  product?.name ||
                  "Không có tên",

                type:
                  "variable",

                sku:
                  String(
                    product?.sku ||
                      "",
                  ).trim() ||
                  null,

                wooPrice:
                  getWooCommercePrice(
                    product,
                  ),

                wooStockQuantity:
                  wooStock.quantity,

                wooStockStatus:
                  wooStock.status,

                wooManageStock:
                  wooStock.manageStock,

                image:
                  product?.images?.[0]
                    ?.src ||
                  null,

                permalink:
                  product?.permalink ||
                  null,
              },
            ];
          }

          return variations.map(
            (variation) => {
              const wooStock =
                getWooCommerceStock(
                  variation,
                );

              return {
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

                type:
                  "variation",

                sku:
                  String(
                    variation?.sku ||
                      "",
                  ).trim() ||
                  null,

                wooPrice:
                  getWooCommercePrice(
                    variation,
                  ),

                wooStockQuantity:
                  wooStock.quantity,

                wooStockStatus:
                  wooStock.status,

                wooManageStock:
                  wooStock.manageStock,

                image:
                  variation?.image?.src ||
                  product?.images?.[0]
                    ?.src ||
                  null,

                permalink:
                  product?.permalink ||
                  null,
              };
            },
          );
        } catch (error) {
          const wooStock =
            getWooCommerceStock(
              product,
            );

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
                product?.name ||
                "Không có tên",

              type:
                "variable",

              sku:
                String(
                  product?.sku ||
                    "",
                ).trim() ||
                null,

              wooPrice:
                getWooCommercePrice(
                  product,
                ),

              wooStockQuantity:
                wooStock.quantity,

              wooStockStatus:
                wooStock.status,

              wooManageStock:
                wooStock.manageStock,

              image:
                product?.images?.[0]
                  ?.src ||
                null,

              permalink:
                product?.permalink ||
                null,

              variationLoadError:
                error?.message ||
                "Không thể tải biến thể",
            },
          ];
        }
      },
    );

  return productRows.flat();
}

/**
 * ========================================
 * MAPPING DATABASE
 * ========================================
 */

function findMappingForRow(
  row,
  mappings,
) {
  if (row.wooVariantId) {
    const byVariant =
      mappings.find(
        (mapping) =>
          String(
            mapping.wooVariantId ||
              "",
          ) ===
          String(
            row.wooVariantId,
          ),
      );

    if (byVariant) {
      return byVariant;
    }
  }

  if (row.sku) {
    const normalizedRowSku =
      normalizeSku(
        row.sku,
      );

    const bySku =
      mappings.find(
        (mapping) =>
          normalizeSku(
            mapping.sku,
          ) ===
          normalizedRowSku,
      );

    if (bySku) {
      return bySku;
    }
  }

  return (
    mappings.find(
      (mapping) =>
        mapping.wooVariantId ===
        null,
    ) ||
    null
  );
}

/**
 * ========================================
 * TRẠNG THÁI SO SÁNH
 * ========================================
 */

function getComparisonStatus({
  sku,
  sapoItem,
  mapping,
  priceMatched,
  stockMatched,
}) {
  if (!sku) {
    return "NO_SKU";
  }

  if (
    mapping?.lastStatus ===
    "FAILED"
  ) {
    return "FAILED";
  }

  if (
    mapping?.lastStatus ===
    "PROCESSING"
  ) {
    return "PROCESSING";
  }

  if (!sapoItem) {
    return "NOT_SYNCED";
  }

  if (
    priceMatched === false &&
    stockMatched === false
  ) {
    return "PRICE_AND_STOCK_DIFFERENT";
  }

  if (
    priceMatched === false
  ) {
    return "PRICE_DIFFERENT";
  }

  if (
    stockMatched === false
  ) {
    return "STOCK_DIFFERENT";
  }

  if (
    priceMatched === null ||
    stockMatched === null
  ) {
    return "DATA_INCOMPLETE";
  }

  return "SYNCED";
}

/**
 * ========================================
 * DASHBOARD DATA
 * ========================================
 */

export async function getDashboardProducts({
  status = "publish",
} = {}) {
  const normalizedStatus =
    String(
      status || "publish",
    ).trim();

  /**
   * Tải WooCommerce và SAPO song song.
   */
  const [
    wooProducts,
    sapoProducts,
  ] = await Promise.all([
    getAllWooCommerceProducts({
      status:
        normalizedStatus,
    }),

    getAllSapoProducts(),
  ]);

  /**
   * Chuyển WooCommerce thành từng SKU.
   */
  const wooRows =
    await buildWooCommerceRows(
      wooProducts,
    );

  const wooProductIds = [
    ...new Set(
      wooRows
        .map(
          (row) =>
            row.wooProductId,
        )
        .filter(Boolean),
    ),
  ];

  /**
   * Lấy mapping PostgreSQL.
   */
  const mappings =
    wooProductIds.length > 0
      ? await prisma.productMapping.findMany(
          {
            where: {
              wooProductId: {
                in:
                  wooProductIds,
              },
            },
          },
        )
      : [];

  const mappingsByWooProductId =
    new Map();

  for (const mapping of mappings) {
    const productId =
      String(
        mapping.wooProductId,
      );

    if (
      !mappingsByWooProductId.has(
        productId,
      )
    ) {
      mappingsByWooProductId.set(
        productId,
        [],
      );
    }

    mappingsByWooProductId
      .get(productId)
      .push(mapping);
  }

  const sapoSkuIndex =
    buildSapoSkuIndex(
      sapoProducts,
    );

  /**
   * Ghép WordPress và SAPO theo SKU.
   */
  const items =
    wooRows.map(
      (row) => {
        const normalizedSku =
          normalizeSku(
            row.sku,
          );

        const sapoItem =
          normalizedSku
            ? sapoSkuIndex.get(
                normalizedSku,
              ) ||
              null
            : null;

        const productMappings =
          mappingsByWooProductId.get(
            row.wooProductId,
          ) ||
          [];

        const mapping =
          findMappingForRow(
            row,
            productMappings,
          );

        /**
         * So sánh giá.
         */
        const wooPrice =
          row.wooPrice;

        const sapoPrice =
          sapoItem?.price ??
          null;

        const canComparePrice =
          wooPrice !== null &&
          sapoPrice !== null;

        const priceDifference =
          canComparePrice
            ? sapoPrice -
              wooPrice
            : null;

        const priceMatched =
          canComparePrice
            ? Math.abs(
                priceDifference,
              ) <
              0.0001
            : null;

        /**
         * So sánh tồn kho.
         */
        const wooStockQuantity =
          row.wooStockQuantity ??
          null;

        const sapoStockQuantity =
          sapoItem?.stockQuantity ??
          null;

        const canCompareStock =
          wooStockQuantity !== null &&
          sapoStockQuantity !== null;

        const stockDifference =
          canCompareStock
            ? sapoStockQuantity -
              wooStockQuantity
            : null;

        const stockMatched =
          canCompareStock
            ? stockDifference === 0
            : null;

        const sapoProductId =
          sapoItem?.sapoProductId ||
          mapping?.sapoProductId ||
          null;

        return {
          wooProductId:
            row.wooProductId,

          wooVariantId:
            row.wooVariantId,

          name:
            row.name,

          type:
            row.type,

          sku:
            row.sku,

          image:
            row.image,

          permalink:
            row.permalink,

          wooProductUrl:
            row.permalink,

          sapoProductUrl:
            buildSapoProductUrl(
              sapoProductId,
            ),

          /**
           * Giá.
           */
          wooPrice,
          sapoPrice,
          priceDifference,
          priceMatched,

          /**
           * Tồn kho.
           */
          wooStockQuantity,

          wooStockStatus:
            row.wooStockStatus ||
            null,

          wooManageStock:
            row.wooManageStock ??
            null,

          sapoStockQuantity,
          stockDifference,
          stockMatched,

          /**
           * SAPO IDs.
           */
          sapoProductId,

          sapoVariantId:
            sapoItem?.sapoVariantId ||
            mapping?.sapoVariantId ||
            null,

          syncStatus:
            getComparisonStatus({
              sku:
                row.sku,

              sapoItem,
              mapping,
              priceMatched,
              stockMatched,
            }),

          lastStatus:
            mapping?.lastStatus ||
            null,

          lastSyncedAt:
            mapping?.lastSyncedAt ||
            null,

          lastError:
            mapping?.lastError ||
            row.variationLoadError ||
            null,
        };
      },
    );

  /**
   * Sắp xếp theo tên.
   */
  items.sort(
    (
      first,
      second,
    ) =>
      String(
        first.name,
      ).localeCompare(
        String(
          second.name,
        ),
        "vi",
      ),
  );

  const summary = {
    totalRows:
      items.length,

    totalWooProducts:
      wooProducts.length,

    totalSapoProducts:
      sapoProducts.length,

    synced:
      items.filter(
        (item) =>
          item.syncStatus ===
          "SYNCED",
      ).length,

    priceMatched:
      items.filter(
        (item) =>
          item.priceMatched ===
          true,
      ).length,

    priceDifferent:
      items.filter(
        (item) =>
          item.priceMatched ===
          false,
      ).length,

    stockMatched:
      items.filter(
        (item) =>
          item.stockMatched ===
          true,
      ).length,

    stockDifferent:
      items.filter(
        (item) =>
          item.stockMatched ===
          false,
      ).length,

    stockUnknown:
      items.filter(
        (item) =>
          item.stockMatched ===
          null,
      ).length,

    notSynced:
      items.filter(
        (item) =>
          item.syncStatus ===
          "NOT_SYNCED",
      ).length,

    noSku:
      items.filter(
        (item) =>
          item.syncStatus ===
          "NO_SKU",
      ).length,

    failed:
      items.filter(
        (item) =>
          item.syncStatus ===
          "FAILED",
      ).length,
  };

  return {
    items,
    summary,

    pagination: {
      page: 1,

      perPage:
        items.length,

      returned:
        items.length,

      total:
        items.length,

      totalPages: 1,
    },

    generatedAt:
      new Date().toISOString(),
  };
}

export default {
  getDashboardProducts,
};