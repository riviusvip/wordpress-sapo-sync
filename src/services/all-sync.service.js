import {
  syncWooCommerceProductsBatch,
} from "./batch-sync.service.js";

/**
 * Chuyển giá trị thành số nguyên dương.
 */
function normalizePositiveInteger(
  value,
  defaultValue,
  maximum = 100,
) {
  const numericValue = Number(value);

  if (
    !Number.isFinite(numericValue) ||
    numericValue <= 0
  ) {
    return defaultValue;
  }

  return Math.min(
    Math.floor(numericValue),
    maximum,
  );
}

/**
 * Chuẩn hóa action của kết quả đồng bộ.
 */
function normalizeAction(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

/**
 * Đọc danh sách kết quả từ batch.
 */
function extractBatchResults(
  batchResult,
) {
  const candidates = [
    batchResult?.results,
    batchResult?.items,
    batchResult?.data?.results,
    batchResult?.data?.items,
  ];

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate;
    }
  }

  return [];
}

/**
 * Đọc tổng số sản phẩm đã xử lý trong batch.
 */
function extractBatchTotal(
  batchResult,
) {
  const candidates = [
    batchResult?.summary?.total,
    batchResult?.total,
    batchResult?.pagination?.returned,
    batchResult?.data?.summary?.total,
  ];

  for (const candidate of candidates) {
    const numericValue = Number(candidate);

    if (Number.isFinite(numericValue)) {
      return numericValue;
    }
  }

  return extractBatchResults(
    batchResult,
  ).length;
}

/**
 * Tạo thống kê từ kết quả batch.
 */
function getBatchSummary(
  batchResult,
) {
  const existingSummary =
    batchResult?.summary ||
    batchResult?.data?.summary ||
    {};

  const results =
    extractBatchResults(
      batchResult,
    );

  const summary = {
    total:
      Number(
        existingSummary.total,
      ) ||
      results.length,

    created:
      Number(
        existingSummary.created,
      ) ||
      0,

    updated:
      Number(
        existingSummary.updated,
      ) ||
      0,

    skipped:
      Number(
        existingSummary.skipped,
      ) ||
      0,

    failed:
      Number(
        existingSummary.failed,
      ) ||
      0,
  };

  /**
   * Nếu batch service chưa trả summary đầy đủ,
   * tự đếm lại theo từng kết quả.
   */
  if (
    summary.created === 0 &&
    summary.updated === 0 &&
    summary.skipped === 0 &&
    summary.failed === 0 &&
    results.length > 0
  ) {
    for (const item of results) {
      const action =
        normalizeAction(
          item?.action ||
          item?.data?.action,
        );

      const success =
        item?.success !== false &&
        item?.status !== "FAILED";

      if (!success) {
        summary.failed += 1;
        continue;
      }

      if (action === "CREATED") {
        summary.created += 1;
      } else if (
        action === "UPDATED"
      ) {
        summary.updated += 1;
      } else if (
        action === "SKIPPED"
      ) {
        summary.skipped += 1;
      }
    }
  }

  return summary;
}

/**
 * Đồng bộ toàn bộ sản phẩm WooCommerce sang SAPO.
 */
export async function syncAllWooCommerceProducts({
  perPage = 20,
  status = "publish",
  force = false,
  maxPages = 1000,
} = {}) {
  const safePerPage =
    normalizePositiveInteger(
      perPage,
      20,
      100,
    );

  const safeMaxPages =
    normalizePositiveInteger(
      maxPages,
      1000,
      10000,
    );

  const normalizedStatus =
    String(
      status || "publish",
    ).trim();

  const startedAt =
    new Date();

  const summary = {
    total: 0,
    created: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    pages: 0,
  };

  const batches = [];

  for (
    let page = 1;
    page <= safeMaxPages;
    page += 1
  ) {
    console.log(
      `Đang đồng bộ trang ${page}, tối đa ${safePerPage} sản phẩm...`,
    );

    const batchResult =
      await syncWooCommerceProductsBatch({
        page,
        perPage:
          safePerPage,
        status:
          normalizedStatus,
        force:
          force === true,
      });

    const batchSummary =
      getBatchSummary(
        batchResult,
      );

    const batchTotal =
      extractBatchTotal(
        batchResult,
      );

    /**
     * Trang rỗng nghĩa là đã hết sản phẩm.
     */
    if (batchTotal === 0) {
      break;
    }

    summary.total +=
      batchSummary.total;

    summary.created +=
      batchSummary.created;

    summary.updated +=
      batchSummary.updated;

    summary.skipped +=
      batchSummary.skipped;

    summary.failed +=
      batchSummary.failed;

    summary.pages += 1;

    batches.push({
      page,
      summary:
        batchSummary,
    });

    console.log(
      [
        `Hoàn tất trang ${page}:`,
        `Tổng ${batchSummary.total}`,
        `Tạo ${batchSummary.created}`,
        `Cập nhật ${batchSummary.updated}`,
        `Bỏ qua ${batchSummary.skipped}`,
        `Lỗi ${batchSummary.failed}`,
      ].join(" "),
    );

    /**
     * Nếu số sản phẩm trả về ít hơn perPage,
     * đây là trang cuối.
     */
    if (
      batchTotal <
      safePerPage
    ) {
      break;
    }
  }

  const completedAt =
    new Date();

  return {
    summary,

    options: {
      perPage:
        safePerPage,

      status:
        normalizedStatus,

      force:
        force === true,
    },

    batches,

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
  syncAllWooCommerceProducts,
};