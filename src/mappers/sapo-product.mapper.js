import crypto from "node:crypto";

/**
 * ========================================
 * HELPER CHUNG
 * ========================================
 */

function hasValue(value) {
  return (
    value !== undefined &&
    value !== null &&
    value !== ""
  );
}

function normalizeString(
  value,
  defaultValue = "",
) {
  if (!hasValue(value)) {
    return defaultValue;
  }

  return String(value).trim();
}

export function normalizeSku(value) {
  return normalizeString(value)
    .toLowerCase();
}

function normalizeNumber(
  value,
  defaultValue = null,
) {
  if (!hasValue(value)) {
    return defaultValue;
  }

  if (typeof value === "number") {
    return Number.isFinite(value)
      ? value
      : defaultValue;
  }

  if (typeof value === "string") {
    const rawValue = value.trim();

    if (!rawValue) {
      return defaultValue;
    }

    const directNumber = Number(rawValue);

    if (Number.isFinite(directNumber)) {
      return directNumber;
    }

    /**
     * Hỗ trợ giá dạng:
     * 18.350.000 đ
     * 18,350,000
     */
    const digitsOnly = rawValue.replace(
      /[^0-9-]/g,
      "",
    );

    if (!digitsOnly) {
      return defaultValue;
    }

    const parsedNumber =
      Number(digitsOnly);

    return Number.isFinite(parsedNumber)
      ? parsedNumber
      : defaultValue;
  }

  return defaultValue;
}

function normalizeBoolean(
  value,
  defaultValue = false,
) {
  if (
    value === true ||
    value === false
  ) {
    return value;
  }

  if (!hasValue(value)) {
    return defaultValue;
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
 * Xóa:
 * - undefined
 * - null
 * - chuỗi rỗng
 *
 * Giữ lại:
 * - số 0
 * - false
 */
function removeEmptyFields(value) {
  if (Array.isArray(value)) {
    return value
      .map((item) =>
        removeEmptyFields(item),
      )
      .filter(
        (item) =>
          item !== undefined &&
          item !== null,
      );
  }

  if (
    value &&
    typeof value === "object" &&
    !(value instanceof Date)
  ) {
    const result = {};

    for (
      const [
        key,
        childValue,
      ] of Object.entries(value)
    ) {
      const cleanedValue =
        removeEmptyFields(
          childValue,
        );

      if (
        cleanedValue === undefined ||
        cleanedValue === null ||
        cleanedValue === ""
      ) {
        continue;
      }

      if (
        Array.isArray(
          cleanedValue,
        ) &&
        cleanedValue.length === 0
      ) {
        continue;
      }

      result[key] =
        cleanedValue;
    }

    return result;
  }

  return value;
}

/**
 * ========================================
 * DỮ LIỆU SẢN PHẨM
 * ========================================
 */

function getProductName(product) {
  return normalizeString(
    product?.name ??
      product?.productName ??
      product?.title,
    "Sản phẩm WordPress",
  );
}

function getProductDescription(product) {
  return normalizeString(
    product?.description?.html ??
      product?.descriptionHtml ??
      product?.description ??
      product?.content?.html ??
      product?.content,
    "",
  );
}

function getProductVendor(product) {
  return normalizeString(
    product?.vendor ??
      product?.brand ??
      product?.brands?.[0]?.name,
    "RIVIUS",
  );
}

function getProductType(product) {
  return normalizeString(
    product?.productType ??
      product?.product_type ??
      product?.categories?.[0]?.name ??
      product?.category,
    "",
  );
}

function getProductTags(product) {
  const tags =
    Array.isArray(product?.tags)
      ? product.tags
      : [];

  return tags
    .map((tag) =>
      normalizeString(
        tag?.name ??
        tag,
      ),
    )
    .filter(Boolean)
    .join(", ");
}

function getProductImages(product) {
  const sourceImages =
    Array.isArray(product?.images)
      ? product.images
      : [];

  return sourceImages
    .map(
      (
        image,
        index,
      ) => ({
        src:
          normalizeString(
            image?.src ??
              image?.url,
          ),

        alt:
          normalizeString(
            image?.alt ??
              image?.name,
          ),

        position:
          normalizeNumber(
            image?.position,
            index + 1,
          ),
      }),
    )
    .filter(
      (image) =>
        Boolean(image.src),
    );
}

function getNormalizedVariants(product) {
  if (
    Array.isArray(
      product?.variants,
    ) &&
    product.variants.length > 0
  ) {
    return product.variants;
  }

  /**
   * Fallback cho sản phẩm đơn.
   */
  return [
    {
      wooProductId:
        product?.wooProductId ??
        product?.id ??
        null,

      wooVariantId:
        null,

      mappingKey:
        `woo-product-${
          product?.wooProductId ??
          product?.id ??
          "unknown"
        }`,

      sku:
        product?.sku ??
        null,

      name:
        getProductName(product),

      /**
       * Hỗ trợ đầy đủ:
       * pricing
       * prices
       * price
       */
      pricing:
        product?.pricing ??
        product?.prices ??
        product?.price ??
        {},

      inventory:
        product?.inventory ??
        {},

      dimensions:
        product?.dimensions ??
        {},

      barcode:
        product?.barcode ??
        null,

      attributes:
        product?.attributes ??
        [],

      image:
        product?.images?.[0]?.src ??
        null,
    },
  ];
}

/**
 * ========================================
 * GIÁ
 * ========================================
 */

/**
 * Đọc giá bán từ nhiều cấu trúc khác nhau.
 *
 * Cấu trúc hiện tại của dự án:
 *
 * variant.pricing.sellingPrice
 * variant.pricing.currentPrice
 */
function getVariantSellingPrice(variant) {
  const candidates = [
    /**
     * Cấu trúc đúng hiện tại.
     */
    variant?.pricing?.sellingPrice,
    variant?.pricing?.currentPrice,
    variant?.pricing?.salePrice,
    variant?.pricing?.regularPrice,

    /**
     * Hỗ trợ cấu trúc cũ.
     */
    variant?.price?.sellingPrice,
    variant?.price?.currentPrice,
    variant?.price?.salePrice,
    variant?.price?.regularPrice,

    variant?.prices?.sellingPrice,
    variant?.prices?.currentPrice,
    variant?.prices?.salePrice,
    variant?.prices?.regularPrice,

    variant?.sellingPrice,
    variant?.currentPrice,
    variant?.salePrice,
    variant?.regularPrice,

    typeof variant?.price ===
      "number" ||
    typeof variant?.price ===
      "string"
      ? variant.price
      : null,
  ];

  for (const candidate of candidates) {
    const number =
      normalizeNumber(
        candidate,
        null,
      );

    if (number !== null) {
      return number;
    }
  }

  return null;
}

function getVariantCompareAtPrice(
  variant,
) {
  const sellingPrice =
    getVariantSellingPrice(
      variant,
    );

  const candidates = [
    variant?.pricing?.compareAtPrice,
    variant?.pricing?.regularPrice,

    variant?.price?.compareAtPrice,
    variant?.price?.regularPrice,

    variant?.prices?.compareAtPrice,
    variant?.prices?.regularPrice,

    variant?.compareAtPrice,
    variant?.regularPrice,
  ];

  for (const candidate of candidates) {
    const number =
      normalizeNumber(
        candidate,
        null,
      );

    if (
      number !== null &&
      sellingPrice !== null &&
      number > sellingPrice
    ) {
      return number;
    }
  }

  return null;
}

/**
 * ========================================
 * THUỘC TÍNH BIẾN THỂ
 * ========================================
 */

function normalizeAttributes(
  attributes,
) {
  if (!Array.isArray(attributes)) {
    return [];
  }

  return attributes
    .map((attribute) => ({
      name:
        normalizeString(
          attribute?.name ??
            attribute?.label ??
            attribute?.attribute,
        ),

      value:
        normalizeString(
          attribute?.option ??
            attribute?.value,
        ),
    }))
    .filter(
      (attribute) =>
        Boolean(
          attribute.name &&
          attribute.value,
        ),
    )
    .slice(0, 3);
}

function buildSapoOptions(variants) {
  const optionMap =
    new Map();

  for (const variant of variants) {
    const attributes =
      normalizeAttributes(
        variant?.attributes,
      );

    for (const attribute of attributes) {
      if (
        !optionMap.has(
          attribute.name,
        )
      ) {
        optionMap.set(
          attribute.name,
          new Set(),
        );
      }

      optionMap
        .get(attribute.name)
        .add(attribute.value);
    }
  }

  return [
    ...optionMap.entries(),
  ]
    .slice(0, 3)
    .map(
      (
        [
          name,
          values,
        ],
        index,
      ) => ({
        name,

        position:
          index + 1,

        values: [
          ...values,
        ],
      }),
    );
}

/**
 * ========================================
 * MAP BIẾN THỂ
 * ========================================
 */

function buildSapoVariant(variant) {
  const sku =
    normalizeString(
      variant?.sku,
    );

  const sellingPrice =
    getVariantSellingPrice(
      variant,
    );

  /**
   * Không tự đặt giá 0 khi mapper
   * không đọc được giá.
   *
   * Như vậy app sẽ báo lỗi thay vì
   * ghi đè toàn bộ giá SAPO thành 0.
   */
  if (sellingPrice === null) {
    throw new Error(
      `Không đọc được giá bán của SKU ${
        sku ||
        "không có SKU"
      }`,
    );
  }

  const attributes =
    normalizeAttributes(
      variant?.attributes,
    );

  const weight =
    normalizeNumber(
      variant?.dimensions?.weight ??
        variant?.weight,
      0,
    );

  const payload = {
    sku,

    /**
     * Giá bán SAPO.
     */
    price:
      sellingPrice,

    /**
     * Giá so sánh/chưa giảm.
     */
    compare_at_price:
      getVariantCompareAtPrice(
        variant,
      ),

    barcode:
      normalizeString(
        variant?.barcode,
      ),

    /**
     * SAPO không chấp nhận weight null.
     */
    weight:
      weight ?? 0,

    weight_unit:
      normalizeString(
        variant?.dimensions?.weightUnit ??
          variant?.weightUnit,
        "kg",
      ),

    requires_shipping:
      normalizeBoolean(
        variant?.requiresShipping,
        true,
      ),

    taxable:
      normalizeBoolean(
        variant?.taxable,
        false,
      ),

    option1:
      attributes[0]?.value ??
      null,

    option2:
      attributes[1]?.value ??
      null,

    option3:
      attributes[2]?.value ??
      null,
  };

  /**
   * Tồn kho xử lý riêng.
   *
   * Không gửi các trường này khi
   * đồng bộ thông tin sản phẩm.
   */
  delete payload
    .inventory_management;

  delete payload
    .inventory_quantity;

  delete payload
    .inventory_item_id;

  delete payload.available;
  delete payload.on_hand;
  delete payload.committed;
  delete payload.incoming;

  return removeEmptyFields(
    payload,
  );
}

/**
 * ========================================
 * MAP SẢN PHẨM
 * ========================================
 */

export function mapNormalizedProductToSapoPayload(
  normalizedProduct,
) {
  if (
    !normalizedProduct ||
    typeof normalizedProduct !==
      "object"
  ) {
    throw new Error(
      "Normalized product không hợp lệ",
    );
  }

  const normalizedVariants =
    getNormalizedVariants(
      normalizedProduct,
    );

  const sapoVariants =
    normalizedVariants.map(
      (variant) =>
        buildSapoVariant(
          variant,
        ),
    );

  const sapoOptions =
    buildSapoOptions(
      normalizedVariants,
    );

  return removeEmptyFields({
    product: {
      name:
        getProductName(
          normalizedProduct,
        ),

      content:
        getProductDescription(
          normalizedProduct,
        ),

      vendor:
        getProductVendor(
          normalizedProduct,
        ),

      product_type:
        getProductType(
          normalizedProduct,
        ),

      tags:
        getProductTags(
          normalizedProduct,
        ),

      status:
        "active",

      variants:
        sapoVariants,

      options:
        sapoOptions,

      images:
        getProductImages(
          normalizedProduct,
        ),
    },
  });
}

/**
 * Alias tương thích code cũ.
 */
export function mapProductToSapoPayload(
  normalizedProduct,
) {
  return mapNormalizedProductToSapoPayload(
    normalizedProduct,
  );
}

/**
 * ========================================
 * GIỮ CÀI ĐẶT TỒN KHO SAPO
 * ========================================
 */

const forbiddenInventoryFields =
  new Set([
    "inventory_quantity",
    "inventory_item_id",
    "available",
    "on_hand",
    "committed",
    "incoming",
    "incoming_owned",
    "incoming_not_owned",
    "packed",
    "reserved",
    "unavailable",
  ]);

function removeInventoryFields(
  variant,
) {
  const cleanedVariant = {
    ...variant,
  };

  for (
    const fieldName of
    forbiddenInventoryFields
  ) {
    delete cleanedVariant[
      fieldName
    ];
  }

  /**
   * Không lấy inventory_management
   * từ WordPress.
   */
  delete cleanedVariant
    .inventory_management;

  return cleanedVariant;
}

function getExistingSapoVariants(
  existingSapoProduct,
) {
  const candidates = [
    existingSapoProduct
      ?.variants,

    existingSapoProduct
      ?.product_variants,

    existingSapoProduct
      ?.data?.variants,

    existingSapoProduct
      ?.data?.product_variants,
  ];

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate;
    }
  }

  return [];
}

/**
 * Giữ:
 * - SAPO Variant ID
 * - trạng thái quản lý tồn
 * - chính sách tồn
 *
 * Đồng thời vẫn cập nhật giá từ WordPress.
 */
export function preserveSapoInventorySettings(
  payload,
  existingSapoProduct,
) {
  if (
    !payload?.product ||
    !Array.isArray(
      payload.product.variants,
    )
  ) {
    return payload;
  }

  const existingVariants =
    getExistingSapoVariants(
      existingSapoProduct,
    );

  const existingVariantBySku =
    new Map();

  for (const existingVariant of existingVariants) {
    const sku =
      normalizeSku(
        existingVariant?.sku,
      );

    if (sku) {
      existingVariantBySku.set(
        sku,
        existingVariant,
      );
    }
  }

  const safeVariants =
    payload.product.variants.map(
      (variant) => {
        const safeVariant =
          removeInventoryFields(
            variant,
          );

        const sku =
          normalizeSku(
            variant?.sku,
          );

        const existingVariant =
          existingVariantBySku.get(
            sku,
          );

        /**
         * Biến thể chưa có trên SAPO.
         */
        if (!existingVariant) {
          return removeEmptyFields(
            safeVariant,
          );
        }

        const result = {
          ...safeVariant,

          /**
           * Giữ đúng SAPO Variant ID.
           */
          id:
            existingVariant.id,
        };

        /**
         * Chỉ gửi inventory_management
         * khi SAPO hiện tại có giá trị.
         *
         * Không gửi chuỗi rỗng.
         */
        const inventoryManagement =
          normalizeString(
            existingVariant
              ?.inventory_management,
          );

        if (inventoryManagement) {
          result.inventory_management =
            inventoryManagement;
        }

        const inventoryPolicy =
          normalizeString(
            existingVariant
              ?.inventory_policy,
          );

        if (inventoryPolicy) {
          result.inventory_policy =
            inventoryPolicy;
        }

        if (
          existingVariant
            ?.lot_management !==
          undefined
        ) {
          result.lot_management =
            Boolean(
              existingVariant
                .lot_management,
            );
        }

        /**
         * Không ghi tồn bằng product API.
         */
        delete result
          .inventory_item_id;

        delete result
          .inventory_quantity;

        return removeEmptyFields(
          result,
        );
      },
    );

  return removeEmptyFields({
    ...payload,

    product: {
      ...payload.product,

      variants:
        safeVariants,
    },
  });
}

/**
 * ========================================
 * HASH PAYLOAD
 * ========================================
 */

function stableSortObject(value) {
  if (Array.isArray(value)) {
    return value.map(
      stableSortObject,
    );
  }

  if (
    value &&
    typeof value ===
      "object"
  ) {
    return Object.keys(value)
      .sort()
      .reduce(
        (
          result,
          key,
        ) => {
          result[key] =
            stableSortObject(
              value[key],
            );

          return result;
        },
        {},
      );
  }

  return value;
}

export function createPayloadHash(
  payload,
) {
  const stablePayload =
    stableSortObject(
      payload,
    );

  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify(
        stablePayload,
      ),
    )
    .digest("hex");
}

export default {
  mapNormalizedProductToSapoPayload,
  mapProductToSapoPayload,
  preserveSapoInventorySettings,
  createPayloadHash,
  normalizeSku,
};