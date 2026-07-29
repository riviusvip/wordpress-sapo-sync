import prisma from "../config/database.js";

import * as normalizationService
  from "./product-normalization.service.js";

import {
  findSapoProductBySku,
  getSapoProductById,
  createSapoProduct,
  updateSapoProduct,
} from "../clients/sapo.client.js";

import {
  mapNormalizedProductToSapoPayload,
  preserveSapoInventorySettings,
  createPayloadHash,
  normalizeSku,
} from "../mappers/sapo-product.mapper.js";

/**
 * ========================================
 * NORMALIZATION SERVICE
 * ========================================
 */

/**
 * Hỗ trợ nhiều tên export khác nhau
 * trong product-normalization.service.js.
 */
function resolveNormalizationFunction() {
  const functionNames = [
    "normalizeWooCommerceProduct",
    "normalizeProduct",
    "normalizeProductById",
    "getNormalizedProduct",
    "getNormalizedWooCommerceProduct",
  ];

  for (const functionName of functionNames) {
    if (
      typeof normalizationService?.[
        functionName
      ] === "function"
    ) {
      return normalizationService[
        functionName
      ];
    }

    if (
      typeof normalizationService
        ?.default?.[
          functionName
        ] === "function"
    ) {
      return normalizationService
        .default[
          functionName
        ];
    }
  }

  if (
    typeof normalizationService
      ?.default === "function"
  ) {
    return normalizationService.default;
  }

  throw new Error(
    [
      "Không tìm thấy hàm chuẩn hóa sản phẩm.",
      `Các export hiện có: ${
        Object.keys(
          normalizationService,
        ).join(", ") ||
        "không có"
      }`,
    ].join(" "),
  );
}

/**
 * ========================================
 * HELPER CHUNG
 * ========================================
 */

function unwrapNormalizedProduct(
  result,
) {
  if (!result) {
    return null;
  }

  if (
    result?.data?.product &&
    typeof result.data.product ===
      "object"
  ) {
    return result.data.product;
  }

  if (
    result?.data &&
    typeof result.data ===
      "object" &&
    !Array.isArray(result.data)
  ) {
    return result.data;
  }

  if (
    result?.product &&
    typeof result.product ===
      "object"
  ) {
    return result.product;
  }

  return result;
}

function getNormalizedVariants(
  normalizedProduct,
) {
  if (
    Array.isArray(
      normalizedProduct?.variants,
    )
  ) {
    return normalizedProduct.variants;
  }

  return [];
}

function getWooProductId(
  normalizedProduct,
  fallbackProductId,
) {
  return String(
    normalizedProduct
      ?.wooProductId ??
      normalizedProduct?.id ??
      fallbackProductId,
  ).trim();
}

function getProductName(
  normalizedProduct,
) {
  return String(
    normalizedProduct?.name ??
      normalizedProduct?.productName ??
      normalizedProduct?.title ??
      "",
  ).trim();
}

function getPrimarySku(
  normalizedProduct,
) {
  const variants =
    getNormalizedVariants(
      normalizedProduct,
    );

  const variantWithSku =
    variants.find((variant) =>
      Boolean(
        String(
          variant?.sku || "",
        ).trim(),
      ),
    );

  if (variantWithSku) {
    return String(
      variantWithSku.sku,
    ).trim();
  }

  return String(
    normalizedProduct?.sku || "",
  ).trim();
}

function getSapoProductId(
  product,
) {
  const value =
    product?.id ??
    product?.product_id ??
    product?._id ??
    null;

  if (
    value === null ||
    value === undefined
  ) {
    return null;
  }

  return String(value);
}

function getSapoVariants(
  product,
) {
  const candidates = [
    product?.variants,
    product?.product_variants,
    product?.data?.variants,
    product?.data
      ?.product_variants,
  ];

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate;
    }
  }

  return [];
}

function getSapoVariantId(
  variant,
) {
  const value =
    variant?.id ??
    variant?.variant_id ??
    variant?._id ??
    null;

  if (
    value === null ||
    value === undefined
  ) {
    return null;
  }

  return String(value);
}

/**
 * Tránh Prisma lỗi nếu object có BigInt.
 */
function toJsonSafe(value) {
  if (
    value === undefined ||
    value === null
  ) {
    return value;
  }

  return JSON.parse(
    JSON.stringify(
      value,
      (
        key,
        childValue,
      ) =>
        typeof childValue ===
        "bigint"
          ? childValue.toString()
          : childValue,
    ),
  );
}

function normalizeError(error) {
  return {
    name:
      error?.name ||
      null,

    message:
      error?.message ||
      "Không xác định được lỗi",

    code:
      error?.code ||
      null,

    status:
      error?.response?.status ||
      error?.sapo?.status ||
      null,

    data:
      error?.response?.data ||
      error?.sapo?.data ||
      null,

    method:
      error?.sapo?.method ||
      null,

    url:
      error?.sapo?.url ||
      null,

    requestData:
      error?.sapo
        ?.requestData ||
      null,
  };
}

/**
 * ========================================
 * DATABASE MAPPING
 * ========================================
 */

function buildMappingKey(
  wooProductId,
  variant,
) {
  if (variant?.mappingKey) {
    return String(
      variant.mappingKey,
    ).trim();
  }

  const wooVariantId =
    variant?.wooVariantId ??
    null;

  if (
    wooVariantId !== null &&
    wooVariantId !== undefined
  ) {
    return [
      "woo",
      wooProductId,
      "variant",
      wooVariantId,
    ].join("-");
  }

  return [
    "woo",
    wooProductId,
    "product",
  ].join("-");
}

function getVariantSku(
  variant,
  normalizedProduct,
) {
  return String(
    variant?.sku ??
      normalizedProduct?.sku ??
      "",
  ).trim();
}

/**
 * Tạo hoặc cập nhật mapping.
 *
 * Không reset trạng thái mapping cũ
 * khi chỉ cập nhật tên hoặc SKU.
 */
async function registerMappings({
  normalizedProduct,
  wooProductId,
}) {
  let variants =
    getNormalizedVariants(
      normalizedProduct,
    );

  /**
   * Fallback cho sản phẩm đơn.
   */
  if (variants.length === 0) {
    variants = [
      {
        wooProductId,
        wooVariantId: null,

        mappingKey:
          `woo-${wooProductId}-product`,

        sku:
          normalizedProduct?.sku ??
          "",

        name:
          getProductName(
            normalizedProduct,
          ),
      },
    ];
  }

  const mappings = [];

  for (const variant of variants) {
    const sku =
      getVariantSku(
        variant,
        normalizedProduct,
      );

    /**
     * SAPO và database mapping cần SKU
     * để ghép đúng biến thể.
     */
    if (!sku) {
      continue;
    }

    const wooVariantId =
      variant?.wooVariantId !==
        undefined &&
      variant?.wooVariantId !==
        null
        ? String(
            variant.wooVariantId,
          )
        : null;

    const mappingKey =
      buildMappingKey(
        wooProductId,
        variant,
      );

    const productName =
      String(
        variant?.name ??
          getProductName(
            normalizedProduct,
          ),
      ).trim();

    const mapping =
      await prisma.productMapping.upsert({
        where: {
          mappingKey,
        },

        update: {
          wooProductId:
            String(
              wooProductId,
            ),

          wooVariantId,

          sku,

          productName,
        },

        create: {
          mappingKey,

          wooProductId:
            String(
              wooProductId,
            ),

          wooVariantId,

          sku,

          productName,

          lastStatus:
            "PENDING",
        },
      });

    mappings.push(mapping);
  }

  return mappings;
}

async function setMappingsProcessing(
  mappingIds,
) {
  if (
    !Array.isArray(mappingIds) ||
    mappingIds.length === 0
  ) {
    return;
  }

  await prisma.productMapping.updateMany({
    where: {
      id: {
        in: mappingIds,
      },
    },

    data: {
      lastStatus:
        "PROCESSING",

      lastError:
        null,
    },
  });
}

async function setMappingsFailed(
  mappingIds,
  errorMessage,
) {
  if (
    !Array.isArray(mappingIds) ||
    mappingIds.length === 0
  ) {
    return;
  }

  await prisma.productMapping.updateMany({
    where: {
      id: {
        in: mappingIds,
      },
    },

    data: {
      lastStatus:
        "FAILED",

      lastError:
        String(
          errorMessage ||
          "Không xác định được lỗi",
        ),
    },
  });
}

/**
 * ========================================
 * SKIP LOGIC
 * ========================================
 */

function canSkipSync({
  mappings,
  payloadHash,
  force,
}) {
  if (force) {
    return false;
  }

  if (
    !Array.isArray(mappings) ||
    mappings.length === 0
  ) {
    return false;
  }

  return mappings.every(
    (mapping) =>
      Boolean(
        mapping.sapoProductId,
      ) &&
      mapping.lastPayloadHash ===
        payloadHash &&
      [
        "SUCCESS",
        "SKIPPED",
      ].includes(
        mapping.lastStatus,
      ),
  );
}

/**
 * ========================================
 * SYNC LOG
 * ========================================
 */

async function createSyncLog({
  mapping = null,

  wooProductId = null,
  wooVariantId = null,

  sapoProductId = null,
  sapoVariantId = null,

  sku = null,

  action,
  status,

  message = null,

  requestPayload = null,
  responsePayload = null,
  errorDetail = null,

  startedAt = new Date(),
  completedAt = new Date(),
}) {
  return prisma.syncLog.create({
    data: {
      productMappingId:
        mapping?.id ??
        null,

      wooProductId:
        wooProductId !== null &&
        wooProductId !== undefined
          ? String(
              wooProductId,
            )
          : null,

      wooVariantId:
        wooVariantId !== null &&
        wooVariantId !== undefined
          ? String(
              wooVariantId,
            )
          : null,

      sapoProductId:
        sapoProductId !== null &&
        sapoProductId !== undefined
          ? String(
              sapoProductId,
            )
          : null,

      sapoVariantId:
        sapoVariantId !== null &&
        sapoVariantId !== undefined
          ? String(
              sapoVariantId,
            )
          : null,

      sku:
        sku ||
        null,

      action,
      status,
      message,

      requestPayload:
        requestPayload !== null
          ? toJsonSafe(
              requestPayload,
            )
          : undefined,

      responsePayload:
        responsePayload !== null
          ? toJsonSafe(
              responsePayload,
            )
          : undefined,

      errorDetail:
        errorDetail !== null
          ? toJsonSafe(
              errorDetail,
            )
          : undefined,

      startedAt,
      completedAt,
    },
  });
}

/**
 * ========================================
 * LƯU KẾT QUẢ THÀNH CÔNG
 * ========================================
 */

async function saveSuccessfulMappings({
  mappings,
  sapoProduct,
  payloadHash,
  action,
  requestPayload,
  startedAt,
}) {
  const sapoProductId =
    getSapoProductId(
      sapoProduct,
    );

  const sapoVariants =
    getSapoVariants(
      sapoProduct,
    );

  const sapoVariantBySku =
    new Map();

  for (const sapoVariant of sapoVariants) {
    const sku =
      normalizeSku(
        sapoVariant?.sku,
      );

    if (sku) {
      sapoVariantBySku.set(
        sku,
        sapoVariant,
      );
    }
  }

  const completedAt =
    new Date();

  const updatedMappings = [];

  for (const mapping of mappings) {
    const matchedVariant =
      sapoVariantBySku.get(
        normalizeSku(
          mapping.sku,
        ),
      ) ||
      null;

    const sapoVariantId =
      getSapoVariantId(
        matchedVariant,
      );

    const updatedMapping =
      await prisma.productMapping.update({
        where: {
          id:
            mapping.id,
        },

        data: {
          sapoProductId,

          sapoVariantId,

          lastPayloadHash:
            payloadHash,

          lastStatus:
            "SUCCESS",

          lastError:
            null,

          lastSyncedAt:
            completedAt,
        },
      });

    updatedMappings.push(
      updatedMapping,
    );

    await createSyncLog({
      mapping:
        updatedMapping,

      wooProductId:
        updatedMapping
          .wooProductId,

      wooVariantId:
        updatedMapping
          .wooVariantId,

      sapoProductId,

      sapoVariantId,

      sku:
        updatedMapping.sku,

      action,

      status:
        "SUCCESS",

      message:
        action === "CREATED"
          ? "Đã tạo sản phẩm trên SAPO"
          : "Đã cập nhật sản phẩm trên SAPO",

      requestPayload,

      responsePayload:
        sapoProduct,

      startedAt,
      completedAt,
    });
  }

  return updatedMappings;
}

/**
 * ========================================
 * LẤY CHI TIẾT SẢN PHẨM SAPO HIỆN TẠI
 * ========================================
 */

/**
 * findSapoProductBySku đôi khi chỉ trả dữ liệu
 * rút gọn từ danh sách sản phẩm.
 *
 * Ta gọi lại API chi tiết để lấy:
 * - Variant ID hiện tại
 * - inventory_management hiện tại
 * - inventory_policy hiện tại
 *
 * Nhờ đó dấu tick quản lý tồn kho được giữ nguyên.
 */
async function getExistingSapoProductDetail(
  existingResult,
) {
  if (!existingResult?.found) {
    return null;
  }

  const productId =
    existingResult?.productId ||
    getSapoProductId(
      existingResult?.product,
    );

  if (!productId) {
    return (
      existingResult?.product ||
      null
    );
  }

  try {
    const product =
      await getSapoProductById(
        productId,
      );

    return (
      product ||
      existingResult?.product ||
      null
    );
  } catch (error) {
    console.warn(
      [
        "Không thể tải chi tiết sản phẩm SAPO.",
        "Sử dụng dữ liệu tìm kiếm làm fallback.",
        error?.message || "",
      ].join(" "),
    );

    return (
      existingResult?.product ||
      null
    );
  }
}

/**
 * ========================================
 * ĐỒNG BỘ SẢN PHẨM CHÍNH
 * ========================================
 */

export async function syncWooCommerceProduct(
  productId,
  {
    force = false,
  } = {},
) {
  const startedAt =
    new Date();

  const normalizedProductId =
    String(
      productId || "",
    ).trim();

  if (!normalizedProductId) {
    throw new Error(
      "WooCommerce Product ID không hợp lệ",
    );
  }

  let mappings = [];
  let requestPayload = null;

  try {
    /**
     * 1. Chuẩn hóa sản phẩm WordPress.
     */
    const normalizeProduct =
      resolveNormalizationFunction();

    const normalizationResult =
      await normalizeProduct(
        normalizedProductId,
      );

    const normalizedProduct =
      unwrapNormalizedProduct(
        normalizationResult,
      );

    if (!normalizedProduct) {
      throw new Error(
        "Không nhận được dữ liệu sản phẩm đã chuẩn hóa",
      );
    }

    const wooProductId =
      getWooProductId(
        normalizedProduct,
        normalizedProductId,
      );

    /**
     * 2. Tạo hoặc cập nhật mapping.
     */
    mappings =
      await registerMappings({
        normalizedProduct,
        wooProductId,
      });

    if (
      mappings.length === 0
    ) {
      throw new Error(
        "Sản phẩm không có SKU hợp lệ để đồng bộ",
      );
    }

    /**
     * 3. Tạo payload cơ bản.
     *
     * Mapper không được gửi:
     * - inventory_quantity
     * - inventory_item_id
     * - inventory_management rỗng
     */
    const basePayload =
      mapNormalizedProductToSapoPayload(
        normalizedProduct,
      );

    const basePayloadHash =
      createPayloadHash(
        basePayload,
      );

    /**
     * 4. Bỏ qua khi payload không thay đổi.
     */
    if (
      canSkipSync({
        mappings,

        payloadHash:
          basePayloadHash,

        force:
          Boolean(force),
      })
    ) {
      const completedAt =
        new Date();

      await prisma.productMapping.updateMany({
        where: {
          id: {
            in:
              mappings.map(
                (mapping) =>
                  mapping.id,
              ),
          },
        },

        data: {
          lastStatus:
            "SKIPPED",

          lastError:
            null,

          lastSyncedAt:
            completedAt,
        },
      });

      for (const mapping of mappings) {
        await createSyncLog({
          mapping,

          wooProductId:
            mapping.wooProductId,

          wooVariantId:
            mapping.wooVariantId,

          sapoProductId:
            mapping.sapoProductId,

          sapoVariantId:
            mapping.sapoVariantId,

          sku:
            mapping.sku,

          action:
            "SKIPPED",

          status:
            "SKIPPED",

          message:
            "Payload không thay đổi",

          requestPayload:
            basePayload,

          startedAt,
          completedAt,
        });
      }

      return {
        action:
          "SKIPPED",

        message:
          "Sản phẩm không có thay đổi",

        wooProductId,

        sapoProductId:
          mappings[0]
            ?.sapoProductId ||
          null,

        payloadHash:
          basePayloadHash,

        mappings,
      };
    }

    /**
     * 5. Đánh dấu đang xử lý.
     */
    await setMappingsProcessing(
      mappings.map(
        (mapping) =>
          mapping.id,
      ),
    );

    /**
     * 6. Tìm SKU chính.
     */
    const primarySku =
      getPrimarySku(
        normalizedProduct,
      );

    if (!primarySku) {
      throw new Error(
        "Không tìm thấy SKU chính của sản phẩm",
      );
    }

    /**
     * 7. Tìm sản phẩm SAPO theo SKU.
     */
    const existingResult =
      await findSapoProductBySku(
        primarySku,
      );

    let sapoProduct;
    let action;

    if (
      existingResult?.found &&
      existingResult?.productId
    ) {
      /**
       * Tải dữ liệu chi tiết hiện tại
       * để giữ đúng Variant ID và quản lý tồn.
       */
      const existingSapoProduct =
        await getExistingSapoProductDetail(
          existingResult,
        );

      /**
       * Làm sạch payload và giữ:
       * - Variant ID hiện tại
       * - inventory_management hiện tại
       * - inventory_policy hiện tại
       *
       * Không gửi:
       * - inventory_quantity
       * - inventory_item_id
       * - available
       * - on_hand
       */
      requestPayload =
        preserveSapoInventorySettings(
          basePayload,
          existingSapoProduct,
        );

      const updatedProduct =
        await updateSapoProduct(
          existingResult.productId,
          requestPayload,
        );

      /**
       * Một số API update không trả đủ variants.
       * Khi đó tải lại sản phẩm sau cập nhật.
       */
      if (
        getSapoVariants(
          updatedProduct,
        ).length > 0
      ) {
        sapoProduct =
          updatedProduct;
      } else {
        try {
          sapoProduct =
            await getSapoProductById(
              existingResult.productId,
            );
        } catch {
          sapoProduct =
            updatedProduct;
        }
      }

      action =
        "UPDATED";
    } else {
      /**
       * Tạo sản phẩm mới.
       *
       * Payload không chứa các trường tồn kho.
       */
      requestPayload =
        basePayload;

      const createdProduct =
        await createSapoProduct(
          requestPayload,
        );

      const createdProductId =
        getSapoProductId(
          createdProduct,
        );

      if (
        createdProductId &&
        getSapoVariants(
          createdProduct,
        ).length === 0
      ) {
        try {
          sapoProduct =
            await getSapoProductById(
              createdProductId,
            );
        } catch {
          sapoProduct =
            createdProduct;
        }
      } else {
        sapoProduct =
          createdProduct;
      }

      action =
        "CREATED";
    }

    /**
     * Hash chỉ dựa trên dữ liệu WordPress,
     * không dựa trên inventory fields của SAPO.
     */
    const finalPayloadHash =
      createPayloadHash(
        basePayload,
      );

    /**
     * 8. Lưu kết quả mapping.
     */
    const updatedMappings =
      await saveSuccessfulMappings({
        mappings,
        sapoProduct,

        payloadHash:
          finalPayloadHash,

        action,

        requestPayload,

        startedAt,
      });

    return {
      action,

      message:
        action === "CREATED"
          ? "Đã tạo sản phẩm trên SAPO"
          : "Đã cập nhật sản phẩm và giữ nguyên quản lý tồn kho",

      wooProductId,

      sapoProductId:
        getSapoProductId(
          sapoProduct,
        ),

      payloadHash:
        finalPayloadHash,

      mappings:
        updatedMappings,

      sapoProduct,
    };
  } catch (error) {
    const normalizedError =
      normalizeError(
        error,
      );

    const completedAt =
      new Date();

    const mappingIds =
      mappings.map(
        (mapping) =>
          mapping.id,
      );

    try {
      await setMappingsFailed(
        mappingIds,
        normalizedError.message,
      );
    } catch (
      mappingError
    ) {
      console.error(
        "Không thể cập nhật trạng thái mapping:",
        mappingError,
      );
    }

    for (const mapping of mappings) {
      try {
        await createSyncLog({
          mapping,

          wooProductId:
            mapping.wooProductId,

          wooVariantId:
            mapping.wooVariantId,

          sapoProductId:
            mapping.sapoProductId,

          sapoVariantId:
            mapping.sapoVariantId,

          sku:
            mapping.sku,

          action:
            "FAILED",

          status:
            "FAILED",

          message:
            normalizedError.message,

          requestPayload,

          errorDetail:
            normalizedError,

          startedAt,
          completedAt,
        });
      } catch (
        logError
      ) {
        console.error(
          "Không thể ghi SyncLog:",
          logError,
        );
      }
    }

    console.error(
      `Lỗi đồng bộ WooCommerce Product ID ${normalizedProductId}:`,
      normalizedError,
    );

    throw error;
  }
}

/**
 * ========================================
 * ALIAS TƯƠNG THÍCH CODE CŨ
 * ========================================
 */

/**
 * Batch service hiện tại đang import
 * đúng tên hàm này.
 */
export async function syncWooCommerceProductToSapo(
  productId,
  options = {},
) {
  return syncWooCommerceProduct(
    productId,
    options,
  );
}

export async function syncProduct(
  productId,
  options = {},
) {
  return syncWooCommerceProduct(
    productId,
    options,
  );
}

export async function syncOneProduct(
  productId,
  options = {},
) {
  return syncWooCommerceProduct(
    productId,
    options,
  );
}

export async function syncSingleProduct(
  productId,
  options = {},
) {
  return syncWooCommerceProduct(
    productId,
    options,
  );
}

export async function syncProductToSapo(
  productId,
  options = {},
) {
  return syncWooCommerceProduct(
    productId,
    options,
  );
}

export default {
  syncWooCommerceProduct,

  syncWooCommerceProductToSapo,

  syncProduct,

  syncOneProduct,

  syncSingleProduct,

  syncProductToSapo,
};