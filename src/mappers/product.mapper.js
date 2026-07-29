const COMMON_HTML_ENTITIES = {
  nbsp: " ",
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
};

function cleanString(value) {
  return String(value ?? "").trim();
}

function decodeHtmlEntities(value = "") {
  return String(value)
    .replace(/&#(\d+);/g, (_, decimalCode) => {
      const codePoint = Number(decimalCode);

      return Number.isInteger(codePoint)
        ? String.fromCodePoint(codePoint)
        : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hexadecimalCode) => {
      const codePoint = Number.parseInt(hexadecimalCode, 16);

      return Number.isInteger(codePoint)
        ? String.fromCodePoint(codePoint)
        : "";
    })
    .replace(
      /&(nbsp|amp|quot|apos|lt|gt);/gi,
      (_, entityName) =>
        COMMON_HTML_ENTITIES[entityName.toLowerCase()] ?? "",
    );
}

export function stripHtml(html = "") {
  return decodeHtmlEntities(
    String(html)
      .replace(
        /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
        "",
      )
      .replace(
        /<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi,
        "",
      )
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<\/p>/gi, " ")
      .replace(/<\/div>/gi, " ")
      .replace(/<\/li>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function toNullableNumber(value) {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return null;
  }

  const numberValue = Number(value);

  return Number.isFinite(numberValue)
    ? numberValue
    : null;
}

function buildFallbackSku(productId, variationId = null) {
  if (variationId) {
    return `WC-${productId}-${variationId}`;
  }

  return `WC-${productId}`;
}

function resolveSku(product, variation = null) {
  const variationSku = cleanString(variation?.sku);

  if (variationSku) {
    return {
      value: variationSku,
      generated: false,
    };
  }

  const productSku = cleanString(product?.sku);

  if (!variation && productSku) {
    return {
      value: productSku,
      generated: false,
    };
  }

  return {
    value: buildFallbackSku(
      product.id,
      variation?.id ?? null,
    ),
    generated: true,
  };
}

function normalizeAttributes(attributes = []) {
  if (!Array.isArray(attributes)) {
    return [];
  }

  return attributes
    .map((attribute) => {
      let values = [];

      if (Array.isArray(attribute.options)) {
        values = attribute.options
          .map(cleanString)
          .filter(Boolean);
      } else if (attribute.option !== undefined) {
        const option = cleanString(attribute.option);

        if (option) {
          values = [option];
        }
      }

      return {
        id: attribute.id ?? null,
        name: cleanString(attribute.name),
        slug: cleanString(attribute.slug),
        values,
        visible:
          attribute.visible === undefined
            ? null
            : Boolean(attribute.visible),
        variation:
          attribute.variation === undefined
            ? null
            : Boolean(attribute.variation),
      };
    })
    .filter(
      (attribute) =>
        attribute.name || attribute.values.length > 0,
    );
}

function buildVariantName(attributes = []) {
  const normalizedAttributes =
    normalizeAttributes(attributes);

  const name = normalizedAttributes
    .flatMap((attribute) =>
      attribute.values.map((value) => {
        if (attribute.name) {
          return `${attribute.name}: ${value}`;
        }

        return value;
      }),
    )
    .filter(Boolean)
    .join(" / ");

  return name || "Mặc định";
}

function normalizeImages(images = []) {
  if (!Array.isArray(images)) {
    return [];
  }

  return images
    .filter((image) => cleanString(image?.src))
    .map((image, index) => ({
      id: image.id ?? null,
      src: cleanString(image.src),
      name: cleanString(image.name),
      alt: cleanString(image.alt),
      position: index + 1,
    }));
}

function normalizeCategories(categories = []) {
  if (!Array.isArray(categories)) {
    return [];
  }

  return categories.map((category) => ({
    id: category.id ?? null,
    name: cleanString(category.name),
    slug: cleanString(category.slug),
  }));
}

function normalizeTags(tags = []) {
  if (!Array.isArray(tags)) {
    return [];
  }

  return tags.map((tag) => ({
    id: tag.id ?? null,
    name: cleanString(tag.name),
    slug: cleanString(tag.slug),
  }));
}

function normalizePrices(item) {
  const currentPrice = toNullableNumber(item.price);
  const regularPrice = toNullableNumber(
    item.regular_price,
  );
  const salePrice = toNullableNumber(item.sale_price);

  const sellingPrice =
    salePrice ?? currentPrice ?? regularPrice;

  const compareAtPrice =
    salePrice !== null &&
    regularPrice !== null &&
    regularPrice > salePrice
      ? regularPrice
      : null;

  return {
    sellingPrice,
    currentPrice,
    regularPrice,
    salePrice,
    compareAtPrice,
    currency: null,
  };
}

function normalizeInventory(item) {
  return {
    manageStock: Boolean(item.manage_stock),
    quantity: toNullableNumber(item.stock_quantity),
    status: cleanString(item.stock_status) || "instock",
    backorders: cleanString(item.backorders) || "no",
    backordersAllowed: Boolean(item.backorders_allowed),
    backordered: Boolean(item.backordered),
  };
}

function normalizeDimensions(item) {
  return {
    weight: toNullableNumber(item.weight),
    length: toNullableNumber(item.dimensions?.length),
    width: toNullableNumber(item.dimensions?.width),
    height: toNullableNumber(item.dimensions?.height),
  };
}

function normalizeSimpleVariant(product) {
  const sku = resolveSku(product);

  return {
    mappingKey: `woo-product:${product.id}`,
    wooProductId: String(product.id),
    wooVariantId: null,

    sku: sku.value,
    skuGenerated: sku.generated,

    name: "Mặc định",
    enabled: product.status === "publish",
    purchasable: Boolean(product.purchasable),

    prices: normalizePrices(product),
    inventory: normalizeInventory(product),
    dimensions: normalizeDimensions(product),

    barcode: "",
    attributes: normalizeAttributes(product.attributes),

    image: product.images?.[0]?.src
      ? cleanString(product.images[0].src)
      : null,
  };
}

function normalizeVariableVariant(
  product,
  variation,
  fallbackImage,
) {
  const sku = resolveSku(product, variation);

  return {
    mappingKey: `woo-variation:${variation.id}`,
    wooProductId: String(product.id),
    wooVariantId: String(variation.id),

    sku: sku.value,
    skuGenerated: sku.generated,

    name: buildVariantName(variation.attributes),
    enabled: variation.status === "publish",
    purchasable: Boolean(variation.purchasable),

    prices: normalizePrices(variation),
    inventory: normalizeInventory(variation),
    dimensions: normalizeDimensions(variation),

    barcode: "",
    attributes: normalizeAttributes(
      variation.attributes,
    ),

    image:
      cleanString(variation.image?.src) ||
      fallbackImage ||
      null,
  };
}

export function normalizeWooCommerceProduct(
  product,
  variations = [],
) {
  if (!product || !product.id) {
    throw new Error(
      "Dữ liệu sản phẩm WooCommerce không hợp lệ",
    );
  }

  const images = normalizeImages(product.images);
  const fallbackImage = images[0]?.src ?? null;

  const isVariable = product.type === "variable";

  const normalizedVariants = isVariable
    ? variations.map((variation) =>
        normalizeVariableVariant(
          product,
          variation,
          fallbackImage,
        ),
      )
    : [normalizeSimpleVariant(product)];

  const parentSku = resolveSku(product);

  return {
    schemaVersion: "1.0",
    source: "woocommerce",

    wooProductId: String(product.id),
    parentSku: parentSku.value,
    parentSkuGenerated: parentSku.generated,

    name: cleanString(product.name),
    slug: cleanString(product.slug),
    type: cleanString(product.type) || "simple",
    status: cleanString(product.status),

    published: product.status === "publish",
    featured: Boolean(product.featured),
    catalogVisibility: cleanString(
      product.catalog_visibility,
    ),

    permalink: cleanString(product.permalink),

    descriptions: {
      html:
        product.description ||
        product.short_description ||
        "",

      text: stripHtml(
        product.description ||
          product.short_description ||
          "",
      ),

      shortHtml: product.short_description || "",

      shortText: stripHtml(
        product.short_description || "",
      ),
    },

    categories: normalizeCategories(
      product.categories,
    ),

    tags: normalizeTags(product.tags),

    images,

    attributes: normalizeAttributes(
      product.attributes,
    ),

    variants: normalizedVariants,

    dates: {
      createdAt: product.date_created || null,
      modifiedAt: product.date_modified || null,
    },
  };
}