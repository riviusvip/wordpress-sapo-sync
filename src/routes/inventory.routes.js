import express from "express";

import {
  syncInventoryOnlyAll,
} from "../services/inventory-sync.service.js";

const router =
  express.Router();

router.post(
  "/sync-all",
  async (
    request,
    response,
  ) => {
    try {
      const result =
        await syncInventoryOnlyAll({
          status:
            request.body?.status ||
            "publish",

          onlyDifferent:
            request.body
              ?.onlyDifferent ??
            true,

          includeUnknownSapoStock:
            request.body
              ?.includeUnknownSapoStock ??
            true,
        });

      return response.json({
        success: true,

        message:
          "Đồng bộ tồn kho hoàn tất",

        data:
          result,
      });
    } catch (error) {
      console.error(
        "Inventory sync error:",
        error?.response?.data ||
          error?.sapo?.data ||
          error,
      );

      const statusCode =
        Number(
          error?.response?.status ||
            error?.sapo?.status ||
            500,
        );

      return response
        .status(
          statusCode >= 400 &&
            statusCode <= 599
            ? statusCode
            : 500,
        )
        .json({
          success: false,

          message:
            error?.message ||
            "Không thể đồng bộ tồn kho",

          error: {
            message:
              error?.message ||
              null,

            status:
              error?.response?.status ||
              error?.sapo?.status ||
              null,

            data:
              error?.response?.data ||
              error?.sapo?.data ||
              null,
          },
        });
    }
  },
);

export default router;