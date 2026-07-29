import {
  getWooCommerceProducts,
} from "../clients/woocommerce.client.js";

import {
  syncWooCommerceProductToSapo,
} from "./product-sync.service.js";

/**
 * Lấy danh sách sản phẩm từ nhiều dạng response
 * mà WooCommerce client có thể trả về.
 */
function extractWooCommerceProducts(result) {
  if (Array.isArray(result)) {
    return result;
  }

  const candidates = [
    result?.products,
    result?.data,
    result?.data?.products,
    result?.items,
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
 * Chuẩn hóa Product ID.
 */
function normalizeProductId(value) {
  if (
    value === undefined ||
    value === null
  ) {
    return null;
  }

  const normalizedValue =
    String(value).trim();

  return normalizedValue || null;
}

/**
 * Lấy Product ID từ sản phẩm WooCommerce.
 */
function getWooCommerceProductId(product) {
  return normalizeProductId(
    product?.id ??
      product?.product_id ??
      product?.wooProductId,
  );
}

/**
 * Chuẩn hóa danh sách Product ID được truyền vào.
 */
function normalizeProductIds(productIds) {
  if (!Array.isArray(productIds)) {
    return [];
  }

  const normalizedIds =
    productIds
      .map(normalizeProductId)
      .filter(Boolean);

  /*
   * Loại bỏ ID bị trùng.
   */
  return [...new Set(normalizedIds)];
}

/**
 * Chuyển lỗi thành object có thể trả về JSON.
 */
function serializeSyncError(error) {
  return {
    name:
      error?.name || null,

    message:
      error?.message ||
      "Đồng bộ sản phẩm thất bại",

    code:
      error?.code || null,

    status:
      error?.status ||
      error?.statusCode ||
      error?.response?.status ||
      null,

    data:
      error?.response?.data ||
      null,

    validation:
      error?.validation ||
      null,
  };
}

/**
 * Chuẩn hóa action.
 */
function normalizeAction(action) {
  const normalizedAction =
    String(action || "")
      .trim()
      .toUpperCase();

  const allowedActions = [
    "CREATED",
    "UPDATED",
    "SKIPPED",
  ];

  if (
    allowedActions.includes(
      normalizedAction,
    )
  ) {
    return normalizedAction;
  }

  return "UPDATED";
}

/**
 * Tăng bộ đếm tương ứng với action.
 */
function increaseSummaryCounter(
  summary,
  action,
) {
  if (action === "CREATED") {
    summary.created += 1;
    return;
  }

  if (action === "UPDATED") {
    summary.updated += 1;
    return;
  }

  if (action === "SKIPPED") {
    summary.skipped += 1;
    return;
  }

  summary.failed += 1;
}

/**
 * Đồng bộ một danh sách Product ID.
 *
 * Hệ thống xử lý tuần tự để:
 * - tránh gửi quá nhiều request tới SAPO;
 * - tránh vượt giới hạn API;
 * - dễ xác định sản phẩm bị lỗi;
 * - không làm máy local quá tải.
 */
async function syncProductIds({
  productIds,
  force,
  sourceProducts = [],
}) {
  const startedAt = new Date();
  const results = [];

  const sourceProductMap = new Map();

  for (const product of sourceProducts) {
    const productId =
      getWooCommerceProductId(product);

    if (productId) {
      sourceProductMap.set(
        productId,
        product,
      );
    }
  }

  const summary = {
    total: productIds.length,
    processed: 0,
    successful: 0,
    created: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
  };

  for (let index = 0; index < productIds.length; index += 1) {
    const productId =
      productIds[index];

    const sourceProduct =
      sourceProductMap.get(
        productId,
      );

    const productStartedAt =
      new Date();

    console.log(
      `[BATCH ${index + 1}/${productIds.length}] Đang đồng bộ WooCommerce Product ID ${productId}`,
    );

    try {
      const syncResult =
        await syncWooCommerceProductToSapo(
          productId,
          {
            force,
          },
        );

      const action =
        normalizeAction(
          syncResult?.action,
        );

      const productCompletedAt =
        new Date();

      summary.processed += 1;
      summary.successful += 1;

      increaseSummaryCounter(
        summary,
        action,
      );

      results.push({
        success: true,
        index: index + 1,
        productId,

        productName:
          syncResult?.wooCommerce
            ?.name ||
          sourceProduct?.name ||
          null,

        sku:
          sourceProduct?.sku ||
          null,

        action,

        message:
          syncResult?.message ||
          null,

        sapoProductId:
          syncResult?.sapo
            ?.productId ||
          null,

        variants:
          syncResult?.wooCommerce
            ?.variants ||
          null,

        startedAt:
          productStartedAt
            .toISOString(),

        completedAt:
          productCompletedAt
            .toISOString(),

        durationMs:
          productCompletedAt.getTime() -
          productStartedAt.getTime(),

        warnings:
          syncResult?.warnings ||
          [],
      });

      console.log(
        `[BATCH ${index + 1}/${productIds.length}] ${productId}: ${action}`,
      );
    } catch (error) {
      const productCompletedAt =
        new Date();

      summary.processed += 1;
      summary.failed += 1;

      results.push({
        success: false,
        index: index + 1,
        productId,

        productName:
          sourceProduct?.name ||
          null,

        sku:
          sourceProduct?.sku ||
          null,

        action: "FAILED",

        error:
          serializeSyncError(
            error,
          ),

        startedAt:
          productStartedAt
            .toISOString(),

        completedAt:
          productCompletedAt
            .toISOString(),

        durationMs:
          productCompletedAt.getTime() -
          productStartedAt.getTime(),
      });

      console.error(
        `[BATCH ${index + 1}/${productIds.length}] ${productId}: FAILED`,
        error?.response?.data ||
          error?.message ||
          error,
      );
    }
  }

  const completedAt = new Date();

  return {
    summary,

    force,

    startedAt:
      startedAt.toISOString(),

    completedAt:
      completedAt.toISOString(),

    durationMs:
      completedAt.getTime() -
      startedAt.getTime(),

    results,
  };
}

/**
 * Đồng bộ nhiều sản phẩm WooCommerce.
 *
 * Có hai cách sử dụng:
 *
 * Cách 1:
 * Truyền productIds cụ thể.
 *
 * {
 *   "productIds": [4604, 4605],
 *   "force": false
 * }
 *
 * Cách 2:
 * Lấy sản phẩm theo trang WooCommerce.
 *
 * {
 *   "page": 1,
 *   "perPage": 5,
 *   "status": "publish",
 *   "force": false
 * }
 */
export async function syncWooCommerceProductsBatch({
  productIds,
  page = 1,
  perPage = 5,
  status = "publish",
  force = false,
} = {}) {
  const normalizedProductIds =
    normalizeProductIds(
      productIds,
    );

  /*
   * Trường hợp người dùng truyền danh sách ID.
   */
  if (
    normalizedProductIds.length > 0
  ) {
    /*
     * Chặn một lần gửi quá nhiều sản phẩm.
     */
    if (
      normalizedProductIds.length >
      20
    ) {
      const error = new Error(
        "Mỗi lần chỉ được đồng bộ tối đa 20 Product ID",
      );

      error.status = 400;
      throw error;
    }

    return syncProductIds({
      productIds:
        normalizedProductIds,

      force:
        force === true,
    });
  }

  /*
   * Trường hợp lấy sản phẩm từ WooCommerce
   * theo page và perPage.
   */
  const safePage = Math.max(
    Number(page) || 1,
    1,
  );

  /*
   * Bắt đầu tối đa 20 sản phẩm/lần.
   * Trong giai đoạn thử nghiệm nên dùng 3–5.
   */
  const safePerPage = Math.min(
    Math.max(
      Number(perPage) || 5,
      1,
    ),
    20,
  );

  const normalizedStatus =
    String(
      status || "publish",
    ).trim();

  const wooCommerceResult =
    await getWooCommerceProducts({
      page: safePage,
      perPage: safePerPage,
      status:
        normalizedStatus,
    });

  const products =
    extractWooCommerceProducts(
      wooCommerceResult,
    );

  const idsFromWooCommerce =
    products
      .map(
        getWooCommerceProductId,
      )
      .filter(Boolean);

  const uniqueProductIds = [
    ...new Set(
      idsFromWooCommerce,
    ),
  ];

  if (
    uniqueProductIds.length === 0
  ) {
    return {
      source: {
        type: "woocommerce-page",
        page: safePage,
        perPage: safePerPage,
        status:
          normalizedStatus,
      },

      summary: {
        total: 0,
        processed: 0,
        successful: 0,
        created: 0,
        updated: 0,
        skipped: 0,
        failed: 0,
      },

      force:
        force === true,

      message:
        "Không tìm thấy sản phẩm WooCommerce trong trang này",

      results: [],
    };
  }

  const batchResult =
    await syncProductIds({
      productIds:
        uniqueProductIds,

      force:
        force === true,

      sourceProducts:
        products,
    });

  return {
    source: {
      type: "woocommerce-page",
      page: safePage,
      perPage: safePerPage,
      status:
        normalizedStatus,

      productsReceived:
        products.length,

      productIds:
        uniqueProductIds,
    },

    ...batchResult,
  };
}