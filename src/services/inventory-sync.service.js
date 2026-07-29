import "dotenv/config";

import {
  getDashboardProducts,
} from "./dashboard.service.js";

import {
  updateSapoProductInventory,
} from "../clients/sapo.client.js";

/**
 * ========================================
 * CẤU HÌNH GIỚI HẠN REQUEST
 * ========================================
 */

/**
 * Thời gian nghỉ giữa hai sản phẩm SAPO.
 *
 * Mặc định 700ms.
 */
const requestDelayMs =
  normalizeInteger(
    process.env
      .SAPO_INVENTORY_REQUEST_DELAY_MS,
    700,
    0,
    60000,
  );

/**
 * Số lần thử lại khi gặp lỗi 429
 * hoặc lỗi máy chủ tạm thời.
 */
const maxRetries =
  normalizeInteger(
    process.env
      .SAPO_INVENTORY_MAX_RETRIES,
    5,
    0,
    20,
  );

/**
 * Thời gian chờ ban đầu khi retry.
 */
const retryBaseDelayMs =
  normalizeInteger(
    process.env
      .SAPO_INVENTORY_RETRY_BASE_MS,
    2000,
    500,
    60000,
  );

/**
 * Thời gian chờ retry tối đa.
 */
const retryMaxDelayMs =
  normalizeInteger(
    process.env
      .SAPO_INVENTORY_RETRY_MAX_MS,
    60000,
    1000,
    300000,
  );

/**
 * ========================================
 * HELPER CHUNG
 * ========================================
 */

/**
 * Chuẩn hóa số nguyên.
 */
function normalizeInteger(
  value,
  defaultValue,
  minimum,
  maximum,
) {
  const number =
    Number(value);

  if (
    !Number.isFinite(number)
  ) {
    return defaultValue;
  }

  return Math.min(
    Math.max(
      Math.floor(number),
      minimum,
    ),
    maximum,
  );
}

/**
 * Chuẩn hóa boolean.
 */
function normalizeBoolean(
  value,
  defaultValue = false,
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

/**
 * Nghỉ trong một khoảng thời gian.
 */
function sleep(
  milliseconds,
) {
  const safeMilliseconds =
    Math.max(
      Number(milliseconds) ||
        0,
      0,
    );

  return new Promise(
    (resolve) => {
      setTimeout(
        resolve,
        safeMilliseconds,
      );
    },
  );
}

/**
 * Chuẩn hóa số tồn kho.
 *
 * Số 0 vẫn hợp lệ.
 */
function normalizeStockQuantity(
  value,
) {
  if (
    value === undefined ||
    value === null ||
    value === ""
  ) {
    return null;
  }

  const quantity =
    Number(value);

  if (
    !Number.isFinite(
      quantity,
    )
  ) {
    return null;
  }

  if (quantity < 0) {
    return null;
  }

  return quantity;
}

/**
 * Lấy HTTP status từ lỗi.
 */
function getErrorStatus(
  error,
) {
  const status =
    Number(
      error?.response?.status,
    ) ||
    Number(
      error?.sapo?.status,
    ) ||
    Number(
      error?.statusCode,
    ) ||
    Number(
      error?.status,
    ) ||
    null;

  return Number.isFinite(status)
    ? status
    : null;
}

/**
 * Kiểm tra lỗi có thể thử lại.
 *
 * Bao gồm:
 * - 429: quá nhiều request
 * - 500, 502, 503, 504: lỗi tạm thời
 * - timeout hoặc mất kết nối
 */
function isRetryableError(
  error,
) {
  const status =
    getErrorStatus(error);

  if (
    [
      429,
      500,
      502,
      503,
      504,
    ].includes(status)
  ) {
    return true;
  }

  const code =
    String(
      error?.code || "",
    )
      .trim()
      .toUpperCase();

  return [
    "ECONNRESET",
    "ETIMEDOUT",
    "ECONNABORTED",
    "EAI_AGAIN",
    "ENETUNREACH",
  ].includes(code);
}

/**
 * Đọc header Retry-After.
 *
 * SAPO có thể trả:
 * Retry-After: 5
 *
 * hoặc một thời điểm cụ thể.
 */
function getRetryAfterMs(
  error,
) {
  const headers =
    error?.response?.headers ||
    {};

  const retryAfter =
    headers[
      "retry-after"
    ] ??
    headers[
      "Retry-After"
    ] ??
    null;

  if (
    retryAfter === undefined ||
    retryAfter === null ||
    retryAfter === ""
  ) {
    return null;
  }

  /**
   * Trường hợp Retry-After là số giây.
   */
  const seconds =
    Number(retryAfter);

  if (
    Number.isFinite(seconds) &&
    seconds >= 0
  ) {
    return Math.ceil(
      seconds * 1000,
    );
  }

  /**
   * Trường hợp Retry-After là ngày giờ.
   */
  const retryDate =
    new Date(
      String(retryAfter),
    );

  if (
    Number.isNaN(
      retryDate.getTime(),
    )
  ) {
    return null;
  }

  return Math.max(
    retryDate.getTime() -
      Date.now(),
    0,
  );
}

/**
 * Tính thời gian chờ retry.
 */
function calculateRetryDelay(
  error,
  retryIndex,
) {
  const retryAfterMs =
    getRetryAfterMs(error);

  const exponentialDelay =
    Math.min(
      retryBaseDelayMs *
        2 ** retryIndex,
      retryMaxDelayMs,
    );

  /**
   * Thêm jitter để tránh gửi lại
   * đồng thời đúng một thời điểm.
   */
  const jitter =
    Math.floor(
      Math.random() * 500,
    );

  const calculatedDelay =
    Math.min(
      exponentialDelay +
        jitter,
      retryMaxDelayMs,
    );

  if (
    retryAfterMs !== null
  ) {
    return Math.min(
      Math.max(
        retryAfterMs,
        calculatedDelay,
      ),
      retryMaxDelayMs,
    );
  }

  return calculatedDelay;
}

/**
 * Chạy một tác vụ có retry.
 */
async function executeWithRetry(
  operation,
  {
    label =
      "SAPO request",
  } = {},
) {
  let retryCount = 0;

  while (true) {
    try {
      const value =
        await operation();

      return {
        value,
        retryCount,
      };
    } catch (error) {
      const retryable =
        isRetryableError(
          error,
        );

      if (
        !retryable ||
        retryCount >=
          maxRetries
      ) {
        error.inventoryRetryCount =
          retryCount;

        throw error;
      }

      const waitTime =
        calculateRetryDelay(
          error,
          retryCount,
        );

      const status =
        getErrorStatus(
          error,
        );

      retryCount += 1;

      console.warn(
        [
          `[Inventory retry ${retryCount}/${maxRetries}]`,
          label,
          `HTTP ${status || "không xác định"}`,
          `chờ ${waitTime}ms`,
        ].join(" - "),
      );

      await sleep(
        waitTime,
      );
    }
  }
}

/**
 * Chuẩn hóa lỗi trả về Dashboard.
 */
function normalizeError(
  error,
) {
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
      getErrorStatus(
        error,
      ),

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

    retryCount:
      Number(
        error
          ?.inventoryRetryCount,
      ) || 0,
  };
}

/**
 * ========================================
 * GOM SẢN PHẨM THEO SAPO PRODUCT ID
 * ========================================
 */

/**
 * Một sản phẩm SAPO có thể có nhiều biến thể.
 *
 * Ta gom các biến thể lại để mỗi sản phẩm
 * chỉ gửi một request PUT.
 */
function groupBySapoProduct(
  items,
) {
  const groups =
    new Map();

  for (const item of items) {
    const sapoProductId =
      String(
        item?.sapoProductId ||
        "",
      ).trim();

    const sapoVariantId =
      String(
        item?.sapoVariantId ||
        "",
      ).trim();

    const sku =
      String(
        item?.sku ||
        "",
      ).trim();

    const quantity =
      normalizeStockQuantity(
        item?.wooStockQuantity,
      );

    if (
      !sapoProductId ||
      !sapoVariantId ||
      !sku ||
      quantity === null
    ) {
      continue;
    }

    if (
      !groups.has(
        sapoProductId,
      )
    ) {
      groups.set(
        sapoProductId,
        new Map(),
      );
    }

    groups
      .get(
        sapoProductId,
      )
      .set(
        sapoVariantId,
        {
          id:
            sapoVariantId,

          sku,

          inventory_quantity:
            quantity,

          previousQuantity:
            item
              ?.sapoStockQuantity ??
            null,

          wooProductId:
            item
              ?.wooProductId ||
            null,

          wooVariantId:
            item
              ?.wooVariantId ||
            null,
        },
      );
  }

  return [
    ...groups.entries(),
  ].map(
    ([
      sapoProductId,
      variants,
    ]) => ({
      sapoProductId,

      variants: [
        ...variants.values(),
      ],
    }),
  );
}

/**
 * ========================================
 * LẤY DỮ LIỆU DASHBOARD CÓ RETRY
 * ========================================
 */

async function loadDashboardData(
  status,
) {
  const result =
    await executeWithRetry(
      () =>
        getDashboardProducts({
          status,
        }),

      {
        label:
          "Tải dữ liệu WordPress và SAPO",
      },
    );

  return result;
}

/**
 * ========================================
 * ĐỒNG BỘ TỒN KHO
 * ========================================
 */

/**
 * Chỉ đồng bộ tồn kho:
 *
 * WordPress → SAPO
 *
 * Không cập nhật:
 * - Giá
 * - Tên
 * - Mô tả
 * - Hình ảnh
 * - Trạng thái sản phẩm
 */
export async function syncInventoryOnlyAll({
  status = "publish",

  onlyDifferent = true,

  includeUnknownSapoStock = true,
} = {}) {
  const startedAt =
    new Date();

  const normalizedStatus =
    String(
      status ||
      "publish",
    ).trim();

  const safeOnlyDifferent =
    normalizeBoolean(
      onlyDifferent,
      true,
    );

  const safeIncludeUnknown =
    normalizeBoolean(
      includeUnknownSapoStock,
      true,
    );

  let totalRetries = 0;

  /**
   * Tải toàn bộ dữ liệu có retry.
   */
  const dashboardLoad =
    await loadDashboardData(
      normalizedStatus,
    );

  totalRetries +=
    dashboardLoad.retryCount;

  const dashboardResult =
    dashboardLoad.value;

  const allItems =
    Array.isArray(
      dashboardResult?.items,
    )
      ? dashboardResult.items
      : [];

  const candidates = [];
  const skipped = [];

  /**
   * Lọc các SKU đủ điều kiện.
   */
  for (const item of allItems) {
    const sku =
      String(
        item?.sku ||
        "",
      ).trim();

    const sapoProductId =
      String(
        item?.sapoProductId ||
        "",
      ).trim();

    const sapoVariantId =
      String(
        item?.sapoVariantId ||
        "",
      ).trim();

    const wooQuantity =
      normalizeStockQuantity(
        item?.wooStockQuantity,
      );

    if (!sku) {
      skipped.push({
        wooProductId:
          item?.wooProductId ||
          null,

        sku: null,

        reason:
          "Sản phẩm thiếu SKU",
      });

      continue;
    }

    if (
      item?.wooManageStock ===
      false
    ) {
      skipped.push({
        wooProductId:
          item?.wooProductId ||
          null,

        sku,

        reason:
          "WordPress không bật quản lý tồn kho",
      });

      continue;
    }

    if (
      wooQuantity === null
    ) {
      skipped.push({
        wooProductId:
          item?.wooProductId ||
          null,

        sku,

        reason:
          "WordPress không có số lượng tồn hợp lệ",
      });

      continue;
    }

    if (!sapoProductId) {
      skipped.push({
        wooProductId:
          item?.wooProductId ||
          null,

        sku,

        reason:
          "Không tìm thấy sản phẩm tương ứng trên SAPO",
      });

      continue;
    }

    if (!sapoVariantId) {
      skipped.push({
        wooProductId:
          item?.wooProductId ||
          null,

        sku,

        reason:
          "Không tìm thấy SAPO Variant ID",
      });

      continue;
    }

    /**
     * Tồn đã khớp thì bỏ qua.
     */
    if (
      safeOnlyDifferent &&
      item?.stockMatched ===
        true
    ) {
      skipped.push({
        wooProductId:
          item?.wooProductId ||
          null,

        sku,

        reason:
          "Tồn kho đã khớp",
      });

      continue;
    }

    /**
     * SAPO không trả tồn kho.
     *
     * includeUnknownSapoStock=true:
     * vẫn gửi tồn WordPress sang SAPO.
     */
    if (
      safeOnlyDifferent &&
      item
        ?.sapoStockQuantity ===
        null &&
      !safeIncludeUnknown
    ) {
      skipped.push({
        wooProductId:
          item?.wooProductId ||
          null,

        sku,

        reason:
          "SAPO không trả số lượng tồn để đối chiếu",
      });

      continue;
    }

    candidates.push({
      ...item,

      wooStockQuantity:
        wooQuantity,
    });
  }

  const groups =
    groupBySapoProduct(
      candidates,
    );

  const results = [];

  /**
   * Chạy tuần tự từng SAPO Product ID.
   *
   * Không sử dụng Promise.all vì sẽ dễ
   * gây lỗi HTTP 429.
   */
  for (
    let index = 0;
    index < groups.length;
    index += 1
  ) {
    const group =
      groups[index];

    try {
      console.log(
        [
          `[${index + 1}/${groups.length}]`,
          "Đồng bộ tồn SAPO Product ID:",
          group.sapoProductId,
          `- ${group.variants.length} biến thể`,
        ].join(" "),
      );

      const updateResult =
        await executeWithRetry(
          () =>
            updateSapoProductInventory(
              group.sapoProductId,
              group.variants,
            ),

          {
            label:
              `SAPO Product ID ${group.sapoProductId}`,
          },
        );

      totalRetries +=
        updateResult.retryCount;

      results.push({
        success: true,

        sapoProductId:
          group.sapoProductId,

        variants:
          group.variants,

        retryCount:
          updateResult.retryCount,

        result:
          updateResult.value,
      });
    } catch (error) {
      const normalizedError =
        normalizeError(
          error,
        );

      totalRetries +=
        normalizedError.retryCount;

      console.error(
        `Lỗi đồng bộ tồn SAPO Product ID ${group.sapoProductId}:`,
        normalizedError,
      );

      results.push({
        success: false,

        sapoProductId:
          group.sapoProductId,

        variants:
          group.variants,

        retryCount:
          normalizedError
            .retryCount,

        error:
          normalizedError,
      });
    }

    /**
     * Không cần nghỉ sau phần tử cuối cùng.
     */
    if (
      index <
      groups.length - 1
    ) {
      await sleep(
        requestDelayMs,
      );
    }
  }

  const successfulGroups =
    results.filter(
      (item) =>
        item.success ===
        true,
    );

  const failedGroups =
    results.filter(
      (item) =>
        item.success ===
        false,
    );

  const updatedVariants =
    successfulGroups.reduce(
      (
        total,
        item,
      ) =>
        total +
        item.variants.length,
      0,
    );

  const failedVariants =
    failedGroups.reduce(
      (
        total,
        item,
      ) =>
        total +
        item.variants.length,
      0,
    );

  const completedAt =
    new Date();

  return {
    summary: {
      totalDashboardRows:
        allItems.length,

      eligibleVariants:
        candidates.length,

      productGroups:
        groups.length,

      updatedProductGroups:
        successfulGroups.length,

      failedProductGroups:
        failedGroups.length,

      updatedVariants,

      failedVariants,

      skipped:
        skipped.length,

      totalRetries,
    },

    rateLimit: {
      requestDelayMs,
      maxRetries,
      retryBaseDelayMs,
      retryMaxDelayMs,
    },

    skipped,

    results,

    options: {
      status:
        normalizedStatus,

      onlyDifferent:
        safeOnlyDifferent,

      includeUnknownSapoStock:
        safeIncludeUnknown,
    },

    startedAt:
      startedAt.toISOString(),

    completedAt:
      completedAt.toISOString(),

    durationMs:
      completedAt.getTime() -
      startedAt.getTime(),
  };
}

export default {
  syncInventoryOnlyAll,
};