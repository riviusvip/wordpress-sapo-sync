import "dotenv/config";

import path from "node:path";

import {
  fileURLToPath,
} from "node:url";

import express from "express";

import prisma from "./config/database.js";

import wooCommerceRoutes from "./routes/woocommerce.routes.js";

import normalizationRoutes from "./routes/normalization.routes.js";

import mappingRoutes from "./routes/mapping.routes.js";

import sapoRoutes from "./routes/sapo.routes.js";

import syncRoutes from "./routes/sync.routes.js";

import dashboardRoutes from "./routes/dashboard.routes.js";

import inventoryRoutes from "./routes/inventory.routes.js";

import exportRoutes from "./routes/export.routes.js";

/**
 * ========================================
 * APP CONFIG
 * ========================================
 */

const app = express();

const port = Number(
  process.env.PORT || 5000,
);

const host =
  process.env.HOST ||
  "0.0.0.0";

let httpServer = null;

let isShuttingDown = false;

/**
 * Xác định đường dẫn project.
 */
const currentFilePath =
  fileURLToPath(
    import.meta.url,
  );

const currentDirectory =
  path.dirname(
    currentFilePath,
  );

const publicDirectory =
  path.resolve(
    currentDirectory,
    "..",
    "public",
  );

const dashboardFilePath =
  path.join(
    publicDirectory,
    "dashboard.html",
  );

/**
 * ========================================
 * MIDDLEWARE
 * ========================================
 */

/**
 * Ẩn thông tin Express khỏi header.
 */
app.disable(
  "x-powered-by",
);

/**
 * Đọc JSON request body.
 */
app.use(
  express.json({
    limit: "20mb",
  }),
);

/**
 * Đọc form request body.
 */
app.use(
  express.urlencoded({
    extended: true,
    limit: "20mb",
  }),
);

/**
 * Phục vụ file tĩnh trong thư mục public.
 *
 * Ví dụ:
 * /public/dashboard.html
 */
app.use(
  "/public",
  express.static(
    publicDirectory,
  ),
);

/**
 * Ghi log request.
 */
app.use(
  (
    request,
    response,
    next,
  ) => {
    const startedAt =
      Date.now();

    response.on(
      "finish",
      () => {
        const duration =
          Date.now() -
          startedAt;

        console.log(
          [
            request.method,
            request.originalUrl,
            response.statusCode,
            `${duration}ms`,
          ].join(" "),
        );
      },
    );

    next();
  },
);

/**
 * ========================================
 * TRANG CHỦ API
 * ========================================
 */

app.get(
  "/",
  (
    request,
    response,
  ) => {
    return response.json({
      success: true,

      message:
        "WordPress SAPO Sync API đang hoạt động",

      service: {
        name:
          "wordpress-sapo-sync",

        version:
          "1.3.0",

        environment:
          process.env.NODE_ENV ||
          "development",
      },

      configuration: {
        syncPrice:
          String(
            process.env.SYNC_PRICE ||
            "true",
          ).toLowerCase() ===
          "true",

        syncInventory:
          String(
            process.env.SYNC_INVENTORY ||
            "false",
          ).toLowerCase() ===
          "true",

        inventorySource:
          process.env.INVENTORY_SOURCE ||
          "WOOCOMMERCE",

        inventoryField:
          process.env.SAPO_INVENTORY_FIELD ||
          "inventory_quantity",

        exportBranchName:
          process.env.SAPO_EXPORT_BRANCH_NAME ||
          null,

        exportStorageLocation:
          process.env
            .SAPO_EXPORT_STORAGE_LOCATION ||
          null,
      },

      dashboard: {
        method: "GET",
        url: "/dashboard",
      },

      endpoints: {
        health: {
          method: "GET",
          url: "/health",
        },

        wooCommerce: {
          testConnection: {
            method: "GET",
            url: "/api/woocommerce/test",
          },

          products: {
            method: "GET",
            url: "/api/woocommerce/products?perPage=5",
          },

          productDetail: {
            method: "GET",
            url: "/api/woocommerce/products/:productId",
          },

          variations: {
            method: "GET",
            url: "/api/woocommerce/products/:productId/variations",
          },
        },

        normalization: {
          preview: {
            method: "GET",
            url: "/api/normalization/products/:productId",
          },
        },

        mappings: {
          register: {
            method: "POST",
            url: "/api/mappings/register/:productId",
          },

          list: {
            method: "GET",
            url: "/api/mappings",
          },

          detail: {
            method: "GET",
            url: "/api/mappings/:mappingId",
          },
        },

        sapo: {
          testConnection: {
            method: "GET",
            url: "/api/sapo/test",
          },

          products: {
            method: "GET",
            url: "/api/sapo/products?page=1&limit=5",
          },

          searchBySku: {
            method: "GET",
            url: "/api/sapo/search?sku=YOUR_SKU",
          },

          productDetail: {
            method: "GET",
            url: "/api/sapo/products/:productId",
          },
        },

        synchronization: {
          syncOneProduct: {
            method: "POST",
            url: "/api/sync/products/:productId",

            body: {
              force: true,
            },
          },

          syncBatch: {
            method: "POST",
            url: "/api/sync/batch",

            body: {
              page: 1,
              perPage: 20,
              status: "publish",
              force: false,
            },
          },

          syncAll: {
            method: "POST",
            url: "/api/sync/all",

            body: {
              perPage: 20,
              status: "publish",
              force: true,
            },
          },

          syncInventoryOnly: {
            method: "POST",
            url: "/api/inventory/sync-all",

            body: {
              status: "publish",
              onlyDifferent: true,
              includeUnknownSapoStock: true,
            },
          },
        },

        export: {
          wordpressInventory: {
            method: "GET",
            url:
              "/api/export/wordpress-inventory.xlsx?status=publish",
          },
        },

        dashboardApi: {
          products: {
            method: "GET",
            url:
              "/api/dashboard/products?status=publish",
          },

          deleteSapoProduct: {
            method: "DELETE",
            url:
              "/api/dashboard/sapo-products/:productId",

            body: {
              confirm: "DELETE",
            },
          },
        },
      },
    });
  },
);

/**
 * ========================================
 * HEALTH CHECK
 * ========================================
 */

app.get(
  "/health",
  async (
    request,
    response,
  ) => {
    try {
      await prisma.$queryRaw`
        SELECT 1
      `;

      return response.json({
        success: true,

        service:
          "wordpress-sapo-sync",

        server:
          "running",

        database:
          "connected",

        environment:
          process.env.NODE_ENV ||
          "development",

        syncInventory:
          String(
            process.env.SYNC_INVENTORY ||
            "false",
          ).toLowerCase() ===
          "true",

        inventorySource:
          process.env.INVENTORY_SOURCE ||
          "WOOCOMMERCE",

        inventoryField:
          process.env.SAPO_INVENTORY_FIELD ||
          "inventory_quantity",

        exportEnabled:
          true,

        timestamp:
          new Date().toISOString(),
      });
    } catch (error) {
      console.error(
        "Health check error:",
        error,
      );

      return response
        .status(503)
        .json({
          success: false,

          service:
            "wordpress-sapo-sync",

          server:
            "running",

          database:
            "disconnected",

          error:
            error?.message ||
            "Không thể kết nối PostgreSQL",

          timestamp:
            new Date().toISOString(),
        });
    }
  },
);

/**
 * ========================================
 * DASHBOARD PAGE
 * ========================================
 */

app.get(
  "/dashboard",
  (
    request,
    response,
    next,
  ) => {
    response.sendFile(
      dashboardFilePath,
      (error) => {
        if (!error) {
          return;
        }

        console.error(
          "Dashboard file error:",
          error,
        );

        if (
          response.headersSent
        ) {
          next(error);
          return;
        }

        if (
          error?.code ===
          "ENOENT"
        ) {
          response
            .status(404)
            .json({
              success: false,

              message:
                "Không tìm thấy file Dashboard",

              expectedPath:
                dashboardFilePath,

              error:
                "Kiểm tra file public/dashboard.html",
            });

          return;
        }

        next(error);
      },
    );
  },
);

/**
 * ========================================
 * API ROUTES
 * ========================================
 */

/**
 * WooCommerce.
 */
app.use(
  "/api/woocommerce",
  wooCommerceRoutes,
);

/**
 * Chuẩn hóa sản phẩm.
 */
app.use(
  "/api/normalization",
  normalizationRoutes,
);

/**
 * Mapping WooCommerce ↔ SAPO.
 */
app.use(
  "/api/mappings",
  mappingRoutes,
);

/**
 * SAPO.
 */
app.use(
  "/api/sapo",
  sapoRoutes,
);

/**
 * Đồng bộ toàn bộ thông tin sản phẩm.
 *
 * POST /api/sync/products/:productId
 * POST /api/sync/batch
 * POST /api/sync/all
 */
app.use(
  "/api/sync",
  syncRoutes,
);

/**
 * Dashboard API.
 *
 * GET    /api/dashboard/products
 * DELETE /api/dashboard/sapo-products/:productId
 */
app.use(
  "/api/dashboard",
  dashboardRoutes,
);

/**
 * Chỉ đồng bộ tồn kho.
 *
 * POST /api/inventory/sync-all
 */
app.use(
  "/api/inventory",
  inventoryRoutes,
);

/**
 * Xuất file Excel tồn kho WordPress
 * theo định dạng import SAPO.
 *
 * GET /api/export/wordpress-inventory.xlsx
 *
 * Route này phải nằm trước 404 handler.
 */
app.use(
  "/api/export",
  exportRoutes,
);

/**
 * ========================================
 * 404 HANDLER
 * ========================================
 */

app.use(
  (
    request,
    response,
  ) => {
    return response
      .status(404)
      .json({
        success: false,

        message:
          "Endpoint không tồn tại",

        method:
          request.method,

        path:
          request.originalUrl,
      });
  },
);

/**
 * ========================================
 * GLOBAL ERROR HANDLER
 * ========================================
 */

app.use(
  (
    error,
    request,
    response,
    next,
  ) => {
    console.error(
      "Unhandled application error:",
      {
        name:
          error?.name,

        message:
          error?.message,

        code:
          error?.code,

        stack:
          error?.stack,

        responseStatus:
          error?.response?.status ||
          error?.sapo?.status,

        responseData:
          error?.response?.data ||
          error?.sapo?.data,

        requestMethod:
          request.method,

        requestPath:
          request.originalUrl,
      },
    );

    if (
      response.headersSent
    ) {
      return next(error);
    }

    const rawStatusCode =
      Number(
        error?.status,
      ) ||
      Number(
        error?.statusCode,
      ) ||
      Number(
        error?.response?.status,
      ) ||
      Number(
        error?.sapo?.status,
      ) ||
      500;

    const statusCode =
      rawStatusCode >= 400 &&
      rawStatusCode <= 599
        ? rawStatusCode
        : 500;

    return response
      .status(
        statusCode,
      )
      .json({
        success: false,

        message:
          error?.message ||
          "Đã xảy ra lỗi trong hệ thống",

        error: {
          name:
            error?.name ||
            null,

          code:
            error?.code ||
            null,

          status:
            statusCode,

          data:
            error?.response?.data ||
            error?.sapo?.data ||
            null,

          meta:
            error?.meta ||
            null,

          validation:
            error?.validation ||
            null,
        },
      });
  },
);

/**
 * ========================================
 * START SERVER
 * ========================================
 */

async function startServer() {
  try {
    await prisma.$connect();

    console.log(
      "Đã kết nối PostgreSQL thành công.",
    );

    httpServer =
      app.listen(
        port,
        host,
        () => {
          console.log("");
          console.log(
            "==================================================",
          );

          console.log(
            " WORDPRESS → SAPO SYNC API",
          );

          console.log(
            "==================================================",
          );

          console.log(
            `Server: http://localhost:${port}`,
          );

          console.log(
            `Dashboard: http://localhost:${port}/dashboard`,
          );

          console.log(
            `Health: http://localhost:${port}/health`,
          );

          console.log(
            `SYNC_INVENTORY: ${
              String(
                process.env.SYNC_INVENTORY ||
                "false",
              ).toLowerCase() ===
              "true"
                ? "ON"
                : "OFF"
            }`,
          );

          console.log(
            `INVENTORY_SOURCE: ${
              process.env.INVENTORY_SOURCE ||
              "WOOCOMMERCE"
            }`,
          );

          console.log(
            `SAPO_INVENTORY_FIELD: ${
              process.env.SAPO_INVENTORY_FIELD ||
              "inventory_quantity"
            }`,
          );

          console.log("");

          console.log(
            "WOOCOMMERCE",
          );

          console.log(
            `Test: http://localhost:${port}/api/woocommerce/test`,
          );

          console.log(
            `Products: http://localhost:${port}/api/woocommerce/products?perPage=5`,
          );

          console.log(
            `Product detail: http://localhost:${port}/api/woocommerce/products/PRODUCT_ID`,
          );

          console.log("");

          console.log(
            "SAPO",
          );

          console.log(
            `Test: http://localhost:${port}/api/sapo/test`,
          );

          console.log(
            `Products: http://localhost:${port}/api/sapo/products?page=1&limit=5`,
          );

          console.log(
            `Search SKU: http://localhost:${port}/api/sapo/search?sku=YOUR_SKU`,
          );

          console.log("");

          console.log(
            "SYNC",
          );

          console.log(
            `One product: POST http://localhost:${port}/api/sync/products/PRODUCT_ID`,
          );

          console.log(
            `Batch: POST http://localhost:${port}/api/sync/batch`,
          );

          console.log(
            `All: POST http://localhost:${port}/api/sync/all`,
          );

          console.log(
            `Inventory only: POST http://localhost:${port}/api/inventory/sync-all`,
          );

          console.log("");

          console.log(
            "EXPORT",
          );

          console.log(
            `WordPress inventory: GET http://localhost:${port}/api/export/wordpress-inventory.xlsx?status=publish`,
          );

          console.log("");

          console.log(
            "DASHBOARD API",
          );

          console.log(
            `Products: http://localhost:${port}/api/dashboard/products?status=publish`,
          );

          console.log(
            `Delete SAPO product: DELETE http://localhost:${port}/api/dashboard/sapo-products/PRODUCT_ID`,
          );

          console.log(
            "==================================================",
          );

          console.log("");
        },
      );

    httpServer.on(
      "error",
      async (error) => {
        console.error(
          "HTTP server error:",
          error,
        );

        try {
          await prisma.$disconnect();
        } catch (
          disconnectError
        ) {
          console.error(
            "Lỗi khi ngắt Prisma:",
            disconnectError,
          );
        }

        process.exit(1);
      },
    );
  } catch (error) {
    console.error(
      "Không thể khởi động server:",
      error,
    );

    try {
      await prisma.$disconnect();
    } catch (
      disconnectError
    ) {
      console.error(
        "Lỗi khi ngắt Prisma:",
        disconnectError,
      );
    }

    process.exit(1);
  }
}

/**
 * ========================================
 * GRACEFUL SHUTDOWN
 * ========================================
 */

async function shutdown(
  signal,
) {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;

  console.log("");

  console.log(
    `Nhận tín hiệu ${signal}. Đang dừng ứng dụng...`,
  );

  const forceExitTimer =
    setTimeout(
      () => {
        console.error(
          "Ứng dụng không dừng đúng thời gian. Buộc thoát.",
        );

        process.exit(1);
      },
      10000,
    );

  forceExitTimer.unref();

  try {
    if (httpServer) {
      await new Promise(
        (
          resolve,
          reject,
        ) => {
          httpServer.close(
            (error) => {
              if (error) {
                reject(error);
                return;
              }

              resolve();
            },
          );
        },
      );

      console.log(
        "Đã dừng Express server.",
      );
    }

    await prisma.$disconnect();

    console.log(
      "Đã ngắt kết nối PostgreSQL.",
    );

    process.exit(0);
  } catch (error) {
    console.error(
      "Lỗi khi dừng ứng dụng:",
      error,
    );

    process.exit(1);
  }
}

/**
 * Ctrl + C.
 */
process.on(
  "SIGINT",
  () => {
    shutdown(
      "SIGINT",
    );
  },
);

/**
 * Tín hiệu dừng từ hệ điều hành.
 */
process.on(
  "SIGTERM",
  () => {
    shutdown(
      "SIGTERM",
    );
  },
);

/**
 * Promise bị reject nhưng chưa được catch.
 */
process.on(
  "unhandledRejection",
  (reason) => {
    console.error(
      "Unhandled Promise Rejection:",
      reason,
    );
  },
);

/**
 * Lỗi JavaScript nghiêm trọng.
 */
process.on(
  "uncaughtException",
  (error) => {
    console.error(
      "Uncaught Exception:",
      error,
    );

    shutdown(
      "uncaughtException",
    );
  },
);

startServer();

export default app;