import express from "express";

import {
  buildWordPressInventoryExport,
} from "../services/inventory-export.service.js";

const router =
  express.Router();

/**
 * GET /api/export/wordpress-inventory.xlsx
 *
 * Xuất file tồn kho WordPress
 * theo định dạng import SAPO.
 */
router.get(
  "/wordpress-inventory.xlsx",
  async (
    request,
    response,
  ) => {
    try {
      const result =
        await buildWordPressInventoryExport({
          status:
            request.query?.status ||
            "publish",
        });

      response.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );

      response.setHeader(
        "Content-Disposition",
        `attachment; filename="${result.fileName}"`,
      );

      response.setHeader(
        "Content-Length",
        String(
          result.buffer.length,
        ),
      );

      /**
       * Thống kê để Dashboard hiển thị.
       */
      response.setHeader(
        "X-Exported-Rows",
        String(
          result.stats
            .exportedRows,
        ),
      );

      response.setHeader(
        "X-Skipped-No-Sku",
        String(
          result.stats
            .skippedNoSku,
        ),
      );

      response.setHeader(
        "X-Skipped-Duplicate-Sku",
        String(
          result.stats
            .skippedDuplicateSku,
        ),
      );

      response.setHeader(
        "X-Blank-Stock",
        String(
          result.stats
            .blankStock,
        ),
      );

      return response.end(
        result.buffer,
      );
    } catch (error) {
      console.error(
        "Export WordPress inventory error:",
        error?.response?.data ||
          error,
      );

      const statusCode =
        Number(
          error?.response?.status ||
            error?.statusCode ||
            error?.status ||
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
            "Không thể xuất file tồn kho WordPress",

          error: {
            message:
              error?.message ||
              null,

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