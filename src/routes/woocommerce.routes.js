import express from "express";

import {
  getWooCommerceProductById,
  getWooCommerceProducts,
  getWooCommerceVariations,
  testWooCommerceConnection,
} from "../clients/woocommerce.client.js";

const router = express.Router();

function getErrorDetails(error) {
  return {
    message: error.message,
    status: error.response?.status || null,
    data: error.response?.data || null,
  };
}

router.get("/test", async (request, response) => {
  try {
    const result = await testWooCommerceConnection();

    response.json({
      success: true,
      message: "Kết nối WooCommerce thành công",
      data: result,
    });
  } catch (error) {
    console.error(
      "WooCommerce connection error:",
      error.response?.data || error.message,
    );

    response.status(error.response?.status || 500).json({
      success: false,
      message: "Không kết nối được WooCommerce",
      error: getErrorDetails(error),
    });
  }
});

router.get("/products", async (request, response) => {
  try {
    const page = Number(request.query.page || 1);
    const perPage = Math.min(
      Number(request.query.perPage || 10),
      100,
    );

    const result = await getWooCommerceProducts({
      page,
      perPage,
      status: request.query.status,
    });

    response.json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error(
      "Get WooCommerce products error:",
      error.response?.data || error.message,
    );

    response.status(error.response?.status || 500).json({
      success: false,
      message: "Không lấy được danh sách sản phẩm",
      error: getErrorDetails(error),
    });
  }
});

router.get("/products/:productId", async (request, response) => {
  try {
    const product = await getWooCommerceProductById(
      request.params.productId,
    );

    response.json({
      success: true,
      data: product,
    });
  } catch (error) {
    console.error(
      "Get WooCommerce product error:",
      error.response?.data || error.message,
    );

    response.status(error.response?.status || 500).json({
      success: false,
      message: "Không lấy được sản phẩm WooCommerce",
      error: getErrorDetails(error),
    });
  }
});

router.get(
  "/products/:productId/variations",
  async (request, response) => {
    try {
      const variations = await getWooCommerceVariations(
        request.params.productId,
      );

      response.json({
        success: true,
        total: variations.length,
        data: variations,
      });
    } catch (error) {
      console.error(
        "Get WooCommerce variations error:",
        error.response?.data || error.message,
      );

      response.status(error.response?.status || 500).json({
        success: false,
        message: "Không lấy được biến thể sản phẩm",
        error: getErrorDetails(error),
      });
    }
  },
);

export default router;