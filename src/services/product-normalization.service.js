import {
  getWooCommerceProductById,
  getWooCommerceVariations,
} from "../clients/woocommerce.client.js";

import {
  normalizeWooCommerceProduct,
} from "../mappers/product.mapper.js";

export function validateNormalizedProduct(product) {
  const errors = [];
  const warnings = [];

  if (!product.wooProductId) {
    errors.push("Thiếu WooCommerce Product ID");
  }

  if (!product.name) {
    errors.push("Sản phẩm chưa có tên");
  }

  if (
    !Array.isArray(product.variants) ||
    product.variants.length === 0
  ) {
    errors.push(
      "Sản phẩm không có biến thể để đồng bộ",
    );
  }

  const skuList = product.variants
    .map((variant) => variant.sku)
    .filter(Boolean);

  const duplicatedSkus = skuList.filter(
    (sku, index) => skuList.indexOf(sku) !== index,
  );

  if (duplicatedSkus.length > 0) {
    errors.push(
      `SKU bị trùng trong cùng sản phẩm: ${[
        ...new Set(duplicatedSkus),
      ].join(", ")}`,
    );
  }

  for (const variant of product.variants) {
    if (!variant.sku) {
      errors.push(
        `Biến thể "${variant.name}" chưa có SKU`,
      );
    }

    if (variant.skuGenerated) {
      warnings.push(
        `Biến thể "${variant.name}" đang dùng SKU tự tạo: ${variant.sku}`,
      );
    }

    if (variant.prices.sellingPrice === null) {
      warnings.push(
        `Biến thể "${variant.name}" chưa có giá bán`,
      );
    }

    if (
      variant.inventory.manageStock &&
      variant.inventory.quantity === null
    ) {
      warnings.push(
        `Biến thể "${variant.name}" bật quản lý kho nhưng chưa có số lượng`,
      );
    }
  }

  if (product.images.length === 0) {
    warnings.push("Sản phẩm chưa có ảnh");
  }

  if (!product.descriptions.text) {
    warnings.push("Sản phẩm chưa có mô tả");
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export async function getNormalizedWooCommerceProduct(
  productId,
) {
  const numericProductId = Number(productId);

  if (
    !Number.isInteger(numericProductId) ||
    numericProductId <= 0
  ) {
    throw new Error(
      "WooCommerce Product ID không hợp lệ",
    );
  }

  const rawProduct =
    await getWooCommerceProductById(numericProductId);

  let rawVariations = [];

  if (rawProduct.type === "variable") {
    rawVariations =
      await getWooCommerceVariations(
        numericProductId,
      );
  }

  const normalizedProduct =
    normalizeWooCommerceProduct(
      rawProduct,
      rawVariations,
    );

  const validation =
    validateNormalizedProduct(
      normalizedProduct,
    );

  return {
    product: normalizedProduct,
    validation,
    sourceSummary: {
      productType: rawProduct.type,
      variationCount: rawVariations.length,
    },
  };
}