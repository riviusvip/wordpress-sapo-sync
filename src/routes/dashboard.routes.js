import express from "express";

import prisma from "../config/database.js";

import {
  deleteSapoProduct,
} from "../clients/sapo.client.js";

import {
  getDashboardProducts,
} from "../services/dashboard.service.js";

const router = express.Router();

function getStatusCode(error) {
  const statusCode =
    Number(error?.status) ||
    Number(error?.statusCode) ||
    Number(error?.response?.status) ||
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
 * GET /api/dashboard/products
 */
router.get(
  "/products",
  async (request, response) => {
    try {
      const result =
        await getDashboardProducts({
          page:
            request.query.page ??
            1,

          perPage:
            request.query.perPage ??
            20,

          status:
            request.query.status ??
            "publish",
        });

      return response.json({
        success: true,
        data: result,
      });
    } catch (error) {
      console.error(
        "Dashboard products error:",
        error?.response?.data ||
          error,
      );

      return response
        .status(
          getStatusCode(error),
        )
        .json({
          success: false,

          message:
            "Không thể tải danh sách sản phẩm Dashboard",

          error: {
            name:
              error?.name || null,

            message:
              error?.message || null,

            status:
              error?.response?.status ||
              null,

            data:
              error?.response?.data ||
              null,
          },
        });
    }
  },
);

/**
 * DELETE /api/dashboard/sapo-products/:productId
 *
 * Body:
 * {
 *   "confirm": "DELETE"
 * }
 */
router.delete(
  "/sapo-products/:productId",
  async (request, response) => {
    try {
      if (
        request.body?.confirm !==
        "DELETE"
      ) {
        return response
          .status(400)
          .json({
            success: false,

            message:
              'Bạn phải nhập chính xác "DELETE" để xác nhận',
          });
      }

      const sapoProductId =
        String(
          request.params.productId ||
            "",
        ).trim();

      if (!sapoProductId) {
        return response
          .status(400)
          .json({
            success: false,
            message:
              "SAPO Product ID không hợp lệ",
          });
      }

      const deleteResult =
        await deleteSapoProduct(
          sapoProductId,
        );

      const updatedMappings =
        await prisma.productMapping.updateMany(
          {
            where: {
              sapoProductId,
            },

            data: {
              sapoProductId: null,
              sapoVariantId: null,
              lastPayloadHash: null,
              lastStatus: "PENDING",
              lastError: null,
              lastSyncedAt: null,
            },
          },
        );

      return response.json({
        success: true,

        message:
          "Đã xóa sản phẩm trên SAPO",

        data: {
          sapoProductId,

          affectedMappings:
            updatedMappings.count,

          deleteResult,
        },
      });
    } catch (error) {
      console.error(
        "Delete SAPO product error:",
        error?.response?.data ||
          error,
      );

      return response
        .status(
          getStatusCode(error),
        )
        .json({
          success: false,

          message:
            "Không thể xóa sản phẩm trên SAPO",

          error: {
            name:
              error?.name || null,

            message:
              error?.message || null,

            status:
              error?.response?.status ||
              null,

            data:
              error?.response?.data ||
              null,
          },
        });
    }
  },
);

export default router;