import express from "express";

import {
  getNormalizedWooCommerceProduct,
} from "../services/product-normalization.service.js";

const router = express.Router();

function buildErrorResponse(error) {
  return {
    name: error.name || null,
    message: error.message,
    code: error.code || null,
    status: error.response?.status || null,
    data: error.response?.data || null,
  };
}

router.get(
  "/products/:productId",
  async (request, response) => {
    try {
      const result =
        await getNormalizedWooCommerceProduct(
          request.params.productId,
        );

      response.json({
        success: true,
        message:
          "Chuẩn hóa sản phẩm WooCommerce thành công",
        data: result,
      });
    } catch (error) {
      console.error(
        "Normalization error:",
        error.response?.data || error,
      );

      response
        .status(error.response?.status || 500)
        .json({
          success: false,
          message:
            "Không thể chuẩn hóa sản phẩm WooCommerce",
          error: buildErrorResponse(error),
        });
    }
  },
);

export default router;