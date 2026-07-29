import express from "express";

import * as productSyncService
  from "../services/product-sync.service.js";

import * as batchSyncService
  from "../services/batch-sync.service.js";

import * as allSyncService
  from "../services/all-sync.service.js";

const router =
  express.Router();

/**
 * Tìm một hàm trong service theo nhiều tên khác nhau.
 *
 * Hỗ trợ:
 * - named export
 * - default export là function
 * - default export là object
 */
function resolveServiceFunction(
  serviceModule,
  functionNames,
) {
  for (
    const functionName of
    functionNames
  ) {
    if (
      typeof serviceModule?.[
        functionName
      ] === "function"
    ) {
      return serviceModule[
        functionName
      ];
    }

    if (
      typeof serviceModule
        ?.default?.[
          functionName
        ] === "function"
    ) {
      return serviceModule
        .default[
          functionName
        ];
    }
  }

  if (
    typeof serviceModule
      ?.default === "function"
  ) {
    return serviceModule.default;
  }

  return null;
}

/**
 * Hàm đồng bộ một sản phẩm.
 */
const syncOneProduct =
  resolveServiceFunction(
    productSyncService,
    [
      "syncWooCommerceProduct",
      "syncProduct",
      "syncOneProduct",
      "syncSingleProduct",
      "syncProductToSapo",
    ],
  );

/**
 * Hàm đồng bộ một batch.
 */
const syncBatchProducts =
  resolveServiceFunction(
    batchSyncService,
    [
      "syncWooCommerceProductsBatch",
      "syncProductsBatch",
      "syncBatchProducts",
      "syncBatch",
    ],
  );

/**
 * Hàm đồng bộ toàn bộ.
 */
const syncAllProducts =
  resolveServiceFunction(
    allSyncService,
    [
      "syncAllWooCommerceProducts",
      "syncAllProducts",
      "syncAll",
    ],
  );

/**
 * Chuẩn hóa boolean.
 */
function normalizeBoolean(
  value,
  defaultValue = false,
) {
  if (
    value === undefined ||
    value === null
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
 * Lấy HTTP status từ lỗi.
 */
function getErrorStatus(
  error,
) {
  const statusCode =
    Number(
      error?.response?.status,
    ) ||
    Number(
      error?.statusCode,
    ) ||
    Number(
      error?.status,
    ) ||
    500;

  if (
    statusCode >= 400 &&
    statusCode <= 599
  ) {
    return statusCode;
  }

  return 500;
}

/**
 * Chuẩn hóa lỗi trả về.
 */
function buildErrorResponse(
  error,
) {
  return {
    name:
      error?.name ||
      null,

    message:
      error?.message ||
      null,

    code:
      error?.code ||
      null,

    status:
      error?.response?.status ||
      error?.statusCode ||
      error?.status ||
      null,

    data:
      error?.response?.data ||
      null,

    meta:
      error?.meta ||
      null,

    validation:
      error?.validation ||
      null,
  };
}

/**
 * Kiểm tra một hàm service có tồn tại.
 */
function ensureFunction(
  serviceFunction,
  serviceName,
  serviceModule,
) {
  if (
    typeof serviceFunction ===
    "function"
  ) {
    return;
  }

  const exportedNames =
    Object.keys(
      serviceModule || {},
    );

  throw new Error(
    [
      `Không tìm thấy hàm ${serviceName}.`,
      `Các export hiện có: ${
        exportedNames.length > 0
          ? exportedNames.join(", ")
          : "không có"
      }`,
    ].join(" "),
  );
}

/**
 * ========================================
 * ĐỒNG BỘ MỘT SẢN PHẨM
 * ========================================
 *
 * POST /api/sync/products/:productId
 *
 * Body:
 * {
 *   "force": true
 * }
 */
router.post(
  "/products/:productId",
  async (
    request,
    response,
  ) => {
    try {
      ensureFunction(
        syncOneProduct,
        "đồng bộ một sản phẩm",
        productSyncService,
      );

      const productId =
        String(
          request.params
            .productId || "",
        ).trim();

      if (!productId) {
        return response
          .status(400)
          .json({
            success: false,

            message:
              "WooCommerce Product ID không hợp lệ",
          });
      }

      const force =
        normalizeBoolean(
          request.body?.force,
          false,
        );

      const result =
        await syncOneProduct(
          productId,
          {
            force,
          },
        );

      return response.json({
        success: true,

        message:
          "Đồng bộ sản phẩm hoàn tất",

        data:
          result,
      });
    } catch (error) {
      console.error(
        "Sync product error:",
        error?.response?.data ||
        error,
      );

      return response
        .status(
          getErrorStatus(
            error,
          ),
        )
        .json({
          success: false,

          message:
            error?.message ||
            "Không thể đồng bộ sản phẩm",

          error:
            buildErrorResponse(
              error,
            ),
        });
    }
  },
);

/**
 * ========================================
 * ĐỒNG BỘ MỘT BATCH
 * ========================================
 *
 * POST /api/sync/batch
 *
 * Body:
 * {
 *   "page": 1,
 *   "perPage": 20,
 *   "status": "publish",
 *   "force": false
 * }
 *
 * Hoặc:
 * {
 *   "productIds": ["4604", "4605"],
 *   "force": true
 * }
 */
router.post(
  "/batch",
  async (
    request,
    response,
  ) => {
    try {
      ensureFunction(
        syncBatchProducts,
        "đồng bộ batch",
        batchSyncService,
      );

      const productIds =
        Array.isArray(
          request.body
            ?.productIds,
        )
          ? request.body
              .productIds
              .map((productId) =>
                String(
                  productId,
                ).trim(),
              )
              .filter(Boolean)
          : undefined;

      const page =
        Math.max(
          Number(
            request.body?.page,
          ) || 1,
          1,
        );

      const perPage =
        Math.min(
          Math.max(
            Number(
              request.body
                ?.perPage,
            ) || 20,
            1,
          ),
          100,
        );

      const status =
        String(
          request.body?.status ||
          "publish",
        ).trim();

      const force =
        normalizeBoolean(
          request.body?.force,
          false,
        );

      const result =
        await syncBatchProducts({
          productIds,
          page,
          perPage,
          status,
          force,
        });

      return response.json({
        success: true,

        message:
          "Đồng bộ batch hoàn tất",

        data:
          result,
      });
    } catch (error) {
      console.error(
        "Batch sync error:",
        error?.response?.data ||
        error,
      );

      return response
        .status(
          getErrorStatus(
            error,
          ),
        )
        .json({
          success: false,

          message:
            error?.message ||
            "Không thể đồng bộ batch sản phẩm",

          error:
            buildErrorResponse(
              error,
            ),
        });
    }
  },
);

/**
 * ========================================
 * ĐỒNG BỘ TOÀN BỘ SẢN PHẨM
 * ========================================
 *
 * POST /api/sync/all
 *
 * Body:
 * {
 *   "perPage": 20,
 *   "status": "publish",
 *   "force": true
 * }
 */
router.post(
  "/all",
  async (
    request,
    response,
  ) => {
    try {
      ensureFunction(
        syncAllProducts,
        "đồng bộ toàn bộ sản phẩm",
        allSyncService,
      );

      const perPage =
        Math.min(
          Math.max(
            Number(
              request.body
                ?.perPage,
            ) || 20,
            1,
          ),
          100,
        );

      const maxPages =
        Math.max(
          Number(
            request.body
              ?.maxPages,
          ) || 1000,
          1,
        );

      const status =
        String(
          request.body?.status ||
          "publish",
        ).trim();

      const force =
        normalizeBoolean(
          request.body?.force,
          false,
        );

      const result =
        await syncAllProducts({
          perPage,
          maxPages,
          status,
          force,
        });

      return response.json({
        success: true,

        message:
          "Đồng bộ toàn bộ sản phẩm hoàn tất",

        data:
          result,
      });
    } catch (error) {
      console.error(
        "Sync all error:",
        error?.response?.data ||
        error,
      );

      return response
        .status(
          getErrorStatus(
            error,
          ),
        )
        .json({
          success: false,

          message:
            error?.message ||
            "Không thể đồng bộ toàn bộ sản phẩm",

          error:
            buildErrorResponse(
              error,
            ),
        });
    }
  },
);

export default router;