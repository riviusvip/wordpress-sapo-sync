import express from "express";

import {
  getNormalizedWooCommerceProduct,
} from "../services/product-normalization.service.js";

import {
  getProductMappingById,
  getProductMappings,
  registerProductMappings,
} from "../services/mapping.service.js";

const router = express.Router();

function buildErrorDetails(error) {
  return {
    name: error.name || null,
    message: error.message || null,
    code: error.code || null,
    status: error.response?.status || null,
    data: error.response?.data || null,
    meta: error.meta || null,
  };
}

/**
 * Chuẩn hóa sản phẩm rồi lưu mapping.
 *
 * POST /api/mappings/register/123
 */
router.post(
  "/register/:productId",
  async (request, response) => {
    try {
      const normalizationResult =
        await getNormalizedWooCommerceProduct(
          request.params.productId,
        );

      if (!normalizationResult.validation.valid) {
        return response.status(422).json({
          success: false,

          message:
            "Dữ liệu sản phẩm chưa hợp lệ, không thể lưu mapping",

          validation:
            normalizationResult.validation,
        });
      }

      const mappings =
        await registerProductMappings(
          normalizationResult.product,
        );

      return response.status(201).json({
        success: true,

        message:
          "Đã lưu mapping sản phẩm vào PostgreSQL",

        data: {
          product: {
            wooProductId:
              normalizationResult.product
                .wooProductId,

            name:
              normalizationResult.product.name,

            type:
              normalizationResult.product.type,
          },

          warnings:
            normalizationResult.validation
              .warnings,

          totalMappings: mappings.length,

          mappings,
        },
      });
    } catch (error) {
      console.error(
        "Register mapping error:",
        error,
      );

      const uniqueConstraintError =
        error.code === "P2002";

      return response
        .status(uniqueConstraintError ? 409 : 500)
        .json({
          success: false,

          message: uniqueConstraintError
            ? "SKU đã được sử dụng bởi mapping khác"
            : "Không thể lưu mapping vào PostgreSQL",

          error: buildErrorDetails(error),
        });
    }
  },
);

/**
 * Danh sách mapping.
 *
 * GET /api/mappings
 */
router.get("/", async (request, response) => {
  try {
    const result = await getProductMappings({
      page: request.query.page,
      pageSize: request.query.pageSize,
      wooProductId:
        request.query.wooProductId,
      sku: request.query.sku,
      status: request.query.status,
    });

    return response.json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error(
      "Get mappings error:",
      error,
    );

    return response.status(500).json({
      success: false,
      message:
        "Không lấy được danh sách mapping",
      error: buildErrorDetails(error),
    });
  }
});

/**
 * Chi tiết một mapping.
 *
 * GET /api/mappings/1
 */
router.get(
  "/:mappingId",
  async (request, response) => {
    try {
      const mapping =
        await getProductMappingById(
          request.params.mappingId,
        );

      if (!mapping) {
        return response.status(404).json({
          success: false,
          message: "Không tìm thấy mapping",
        });
      }

      return response.json({
        success: true,
        data: mapping,
      });
    } catch (error) {
      console.error(
        "Get mapping detail error:",
        error,
      );

      return response.status(500).json({
        success: false,
        message:
          "Không lấy được chi tiết mapping",
        error: buildErrorDetails(error),
      });
    }
  },
);

export default router;