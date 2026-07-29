import prisma from "../config/database.js";

/**
 * Chuyển ID sang chuỗi.
 */
function normalizeRequiredId(value, fieldName) {
  const normalizedValue = String(
    value ?? "",
  ).trim();

  if (!normalizedValue) {
    throw new Error(
      `${fieldName} không hợp lệ`,
    );
  }

  return normalizedValue;
}

/**
 * Chuyển ID tùy chọn sang chuỗi hoặc null.
 */
function normalizeOptionalId(value) {
  if (
    value === undefined ||
    value === null ||
    String(value).trim() === ""
  ) {
    return null;
  }

  return String(value).trim();
}

/**
 * Tạo tên hiển thị cho mapping.
 */
function buildProductName(
  product,
  variant,
) {
  const productName = String(
    product?.name || "",
  ).trim();

  const variantName = String(
    variant?.name || "",
  ).trim();

  if (
    !variantName ||
    variantName === "Mặc định"
  ) {
    return productName;
  }

  return `${productName} - ${variantName}`;
}

/**
 * Tìm SKU trùng trong cùng một sản phẩm.
 */
function findDuplicatedSkus(variants) {
  const skuCounter = new Map();

  for (const variant of variants) {
    const sku = String(
      variant?.sku || "",
    ).trim();

    if (!sku) {
      continue;
    }

    skuCounter.set(
      sku,
      (skuCounter.get(sku) || 0) + 1,
    );
  }

  return [...skuCounter.entries()]
    .filter(([, count]) => count > 1)
    .map(([sku]) => sku);
}

/**
 * Đăng ký mapping cho toàn bộ biến thể
 * của một sản phẩm WooCommerce.
 *
 * Quan trọng:
 * Khi mapping đã tồn tại, hàm không đặt lại:
 * - lastStatus
 * - lastPayloadHash
 * - sapoProductId
 * - sapoVariantId
 * - lastSyncedAt
 *
 * Nhờ vậy hệ thống có thể xác định dữ liệu
 * không thay đổi và trả về SKIPPED.
 */
export async function registerProductMappings(
  normalizedProduct,
) {
  if (!normalizedProduct) {
    throw new Error(
      "Dữ liệu sản phẩm chuẩn hóa không hợp lệ",
    );
  }

  const wooProductId =
    normalizeRequiredId(
      normalizedProduct.wooProductId,
      "WooCommerce Product ID",
    );

  if (
    !Array.isArray(
      normalizedProduct.variants,
    ) ||
    normalizedProduct.variants.length === 0
  ) {
    throw new Error(
      "Sản phẩm không có biến thể để tạo mapping",
    );
  }

  const duplicatedSkus =
    findDuplicatedSkus(
      normalizedProduct.variants,
    );

  if (duplicatedSkus.length > 0) {
    throw new Error(
      `SKU bị trùng trong cùng sản phẩm: ${duplicatedSkus.join(
        ", ",
      )}`,
    );
  }

  return prisma.$transaction(
    async (transaction) => {
      const mappings = [];

      for (
        const variant of
        normalizedProduct.variants
      ) {
        const sku = String(
          variant?.sku || "",
        ).trim();

        if (!sku) {
          throw new Error(
            `Biến thể "${
              variant?.name || "Không xác định"
            }" chưa có SKU`,
          );
        }

        const mappingKey = String(
          variant?.mappingKey || "",
        ).trim();

        if (!mappingKey) {
          throw new Error(
            `Biến thể "${
              variant?.name || "Không xác định"
            }" thiếu mappingKey`,
          );
        }

        const wooVariantId =
          normalizeOptionalId(
            variant?.wooVariantId,
          );

        const productName =
          buildProductName(
            normalizedProduct,
            variant,
          );

        const mapping =
          await transaction.productMapping.upsert(
            {
              where: {
                mappingKey,
              },

              /**
               * Mapping đã tồn tại:
               * chỉ cập nhật thông tin WooCommerce.
               *
               * Không đặt lại lastStatus về PENDING.
               */
              update: {
                wooProductId,
                wooVariantId,
                sku,
                productName,
              },

              /**
               * Mapping mới:
               * trạng thái mặc định là PENDING.
               */
              create: {
                mappingKey,
                wooProductId,
                wooVariantId,
                sku,
                productName,
                lastStatus: "PENDING",
              },
            },
          );

        mappings.push(mapping);
      }

      return mappings;
    },
  );
}

/**
 * Lấy danh sách mapping.
 */
export async function getProductMappings(
  {
    page = 1,
    pageSize = 20,
    wooProductId,
    sku,
    status,
  } = {},
) {
  const safePage = Math.max(
    Number(page) || 1,
    1,
  );

  const safePageSize = Math.min(
    Math.max(
      Number(pageSize) || 20,
      1,
    ),
    100,
  );

  const where = {};

  if (wooProductId) {
    where.wooProductId = String(
      wooProductId,
    ).trim();
  }

  if (sku) {
    where.sku = {
      contains: String(sku).trim(),
      mode: "insensitive",
    };
  }

  if (status) {
    const normalizedStatus = String(
      status,
    )
      .trim()
      .toUpperCase();

    const allowedStatuses = [
      "PENDING",
      "PROCESSING",
      "SUCCESS",
      "FAILED",
      "SKIPPED",
    ];

    if (
      !allowedStatuses.includes(
        normalizedStatus,
      )
    ) {
      const error = new Error(
        `Trạng thái không hợp lệ. Giá trị cho phép: ${allowedStatuses.join(
          ", ",
        )}`,
      );

      error.status = 400;
      throw error;
    }

    where.lastStatus =
      normalizedStatus;
  }

  const [items, total] =
    await prisma.$transaction([
      prisma.productMapping.findMany({
        where,

        orderBy: {
          updatedAt: "desc",
        },

        skip:
          (safePage - 1) *
          safePageSize,

        take: safePageSize,
      }),

      prisma.productMapping.count({
        where,
      }),
    ]);

  return {
    items,

    pagination: {
      page: safePage,
      pageSize: safePageSize,
      total,

      totalPages:
        total === 0
          ? 0
          : Math.ceil(
              total / safePageSize,
            ),
    },
  };
}

/**
 * Lấy chi tiết một mapping
 * và 20 log gần nhất.
 */
export async function getProductMappingById(
  id,
) {
  const mappingId = Number(id);

  if (
    !Number.isInteger(mappingId) ||
    mappingId <= 0
  ) {
    const error = new Error(
      "Mapping ID không hợp lệ",
    );

    error.status = 400;
    throw error;
  }

  return prisma.productMapping.findUnique(
    {
      where: {
        id: mappingId,
      },

      include: {
        syncLogs: {
          orderBy: {
            startedAt: "desc",
          },

          take: 20,
        },
      },
    },
  );
}