import express from "express";

import {
  findSapoProductBySku,
  getSapoProductById,
  getSapoProducts,
  testSapoConnection,
} from "../clients/sapo.client.js";

const router = express.Router();

function buildErrorDetails(error) {
  return {
    name: error.name || null,
    message: error.message || null,
    code: error.code || null,

    status:
      error.response?.status ||
      error.status ||
      null,

    data: error.response?.data || null,

    request: {
      method:
        error.config?.method?.toUpperCase() ||
        null,

      baseURL:
        error.config?.baseURL || null,

      url:
        error.config?.url || null,

      params:
        error.config?.params || null,
    },
  };
}

/**
 * GET /api/sapo/test
 */
router.get(
  "/test",
  async (request, response) => {
    try {
      const result =
        await testSapoConnection();

      return response.json({
        success: true,
        message:
          "Kết nối SAPO bằng Basic Authentication thành công",
        data: result,
      });
    } catch (error) {
      console.error(
        "SAPO connection error:",
        error.response?.data || error,
      );

      return response
        .status(
          error.response?.status || 500,
        )
        .json({
          success: false,
          message:
            "Không kết nối được SAPO",
          error: buildErrorDetails(error),
        });
    }
  },
);

/**
 * GET /api/sapo/products
 * GET /api/sapo/products?page=1&limit=5
 */
router.get(
  "/products",
  async (request, response) => {
    try {
      const result =
        await getSapoProducts({
          page: request.query.page,
          limit: request.query.limit,
        });

      return response.json({
        success: true,
        data: result,
      });
    } catch (error) {
      console.error(
        "Get SAPO products error:",
        error.response?.data || error,
      );

      return response
        .status(
          error.response?.status || 500,
        )
        .json({
          success: false,
          message:
            "Không lấy được danh sách sản phẩm SAPO",
          error: buildErrorDetails(error),
        });
    }
  },
);

/**
 * GET /api/sapo/search?sku=ABC-123
 */
router.get(
  "/search",
  async (request, response) => {
    try {
      const sku = String(
        request.query.sku || "",
      ).trim();

      if (!sku) {
        return response.status(400).json({
          success: false,
          message:
            "Thiếu query parameter sku",
        });
      }

      const result =
        await findSapoProductBySku(sku);

      return response.json({
        success: true,
        found: result.found,
        data: result,
      });
    } catch (error) {
      console.error(
        "Search SAPO SKU error:",
        error.response?.data || error,
      );

      return response
        .status(
          error.response?.status || 500,
        )
        .json({
          success: false,
          message:
            "Không thể tìm sản phẩm SAPO theo SKU",
          error: buildErrorDetails(error),
        });
    }
  },
);

/**
 * Route này phải đặt sau /search.
 *
 * GET /api/sapo/products/123
 */
router.get(
  "/products/:productId",
  async (request, response) => {
    try {
      const product =
        await getSapoProductById(
          request.params.productId,
        );

      return response.json({
        success: true,
        data: product,
      });
    } catch (error) {
      console.error(
        "Get SAPO product error:",
        error.response?.data || error,
      );

      return response
        .status(
          error.response?.status || 500,
        )
        .json({
          success: false,
          message:
            "Không lấy được chi tiết sản phẩm SAPO",
          error: buildErrorDetails(error),
        });
    }
  },
);

export default router;