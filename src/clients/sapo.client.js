import "dotenv/config";

import axios from "axios";

/**
 * ========================================
 * CẤU HÌNH SAPO
 * ========================================
 */

const baseUrl = String(
  process.env.SAPO_BASE_URL || "",
)
  .trim()
  .replace(/\/+$/, "");

const apiKey = String(
  process.env.SAPO_API_KEY || "",
).trim();

const apiSecret = String(
  process.env.SAPO_API_SECRET || "",
).trim();

const productsPath = String(
  process.env.SAPO_PRODUCTS_PATH ||
    "/admin/products.json",
).trim();

const productDetailPathTemplate = String(
  process.env.SAPO_PRODUCT_DETAIL_PATH ||
    "/admin/products/{id}.json",
).trim();

const requestTimeout = Number(
  process.env.SAPO_REQUEST_TIMEOUT_MS ||
    30000,
);

/**
 * Trường cập nhật tồn kho.
 *
 * Mặc định:
 * inventory_quantity
 */
const inventoryField = String(
  process.env.SAPO_INVENTORY_FIELD ||
    "inventory_quantity",
).trim();

/**
 * ========================================
 * KIỂM TRA CẤU HÌNH
 * ========================================
 */

if (!baseUrl) {
  throw new Error(
    "Thiếu SAPO_BASE_URL trong file .env",
  );
}

if (!apiKey) {
  throw new Error(
    "Thiếu SAPO_API_KEY trong file .env",
  );
}

if (!apiSecret) {
  throw new Error(
    "Thiếu SAPO_API_SECRET trong file .env",
  );
}

if (
  !Number.isFinite(requestTimeout) ||
  requestTimeout <= 0
) {
  throw new Error(
    "SAPO_REQUEST_TIMEOUT_MS không hợp lệ",
  );
}

if (
  !/^[a-zA-Z0-9_]+$/.test(
    inventoryField,
  )
) {
  throw new Error(
    "SAPO_INVENTORY_FIELD không hợp lệ",
  );
}

/**
 * ========================================
 * AXIOS CLIENT
 * ========================================
 */

const sapoClient = axios.create({
  baseURL: baseUrl,

  timeout:
    requestTimeout,

  auth: {
    username:
      apiKey,

    password:
      apiSecret,
  },

  headers: {
    Accept:
      "application/json",

    "Content-Type":
      "application/json",
  },
});

/**
 * ========================================
 * AXIOS INTERCEPTOR
 * ========================================
 */

sapoClient.interceptors.response.use(
  (response) =>
    response,

  (error) => {
    const enhancedError =
      error;

    enhancedError.sapo = {
      method:
        error.config?.method
          ?.toUpperCase() ||
        null,

      url:
        error.config?.url ||
        null,

      status:
        error.response
          ?.status ||
        null,

      data:
        error.response
          ?.data ||
        null,

      requestData:
        error.config?.data ||
        null,
    };

    return Promise.reject(
      enhancedError,
    );
  },
);

/**
 * ========================================
 * HELPER FUNCTIONS
 * ========================================
 */

function extractProducts(
  responseData,
) {
  if (
    Array.isArray(
      responseData,
    )
  ) {
    return responseData;
  }

  const candidates = [
    responseData?.products,
    responseData?.data,
    responseData?.data
      ?.products,
    responseData?.items,
    responseData?.data
      ?.items,
  ];

  for (
    const candidate of
    candidates
  ) {
    if (
      Array.isArray(
        candidate,
      )
    ) {
      return candidate;
    }
  }

  return [];
}

function extractProduct(
  responseData,
) {
  if (!responseData) {
    return null;
  }

  if (
    responseData.product
  ) {
    return responseData.product;
  }

  if (
    responseData.data?.product
  ) {
    return responseData
      .data.product;
  }

  if (
    responseData.data &&
    typeof responseData.data ===
      "object" &&
    !Array.isArray(
      responseData.data,
    )
  ) {
    return responseData.data;
  }

  return responseData;
}

function extractTotal(
  responseData,
  headers = {},
) {
  const candidates = [
    headers[
      "x-total-count"
    ],

    headers[
      "x-total"
    ],

    responseData?.total,
    responseData?.count,

    responseData?.metadata
      ?.total,

    responseData?.meta
      ?.total,

    responseData?.data
      ?.total,

    responseData?.data
      ?.count,

    responseData?.data
      ?.metadata?.total,

    responseData?.data
      ?.meta?.total,
  ];

  for (
    const value of
    candidates
  ) {
    const numericValue =
      Number(value);

    if (
      Number.isFinite(
        numericValue,
      )
    ) {
      return numericValue;
    }
  }

  return null;
}

function getSapoProductId(
  product,
) {
  return (
    product?.id ??
    product?.product_id ??
    product?._id ??
    null
  );
}

function getSapoVariants(
  product,
) {
  const candidates = [
    product?.variants,
    product
      ?.product_variants,
    product?.data
      ?.variants,
    product?.data
      ?.product_variants,
  ];

  for (
    const candidate of
    candidates
  ) {
    if (
      Array.isArray(
        candidate,
      )
    ) {
      return candidate;
    }
  }

  return [];
}

function normalizeSku(
  value,
) {
  return String(
    value || "",
  )
    .trim()
    .toLowerCase();
}

function productContainsSku(
  product,
  sku,
) {
  const targetSku =
    normalizeSku(sku);

  if (
    !targetSku ||
    !product
  ) {
    return false;
  }

  if (
    normalizeSku(
      product?.sku,
    ) === targetSku
  ) {
    return true;
  }

  return getSapoVariants(
    product,
  ).some(
    (variant) =>
      normalizeSku(
        variant?.sku,
      ) === targetSku,
  );
}

function buildProductDetailPath(
  productId,
) {
  const normalizedProductId =
    String(
      productId || "",
    ).trim();

  if (
    !normalizedProductId
  ) {
    throw new Error(
      "SAPO Product ID không hợp lệ",
    );
  }

  if (
    !productDetailPathTemplate
      .includes("{id}")
  ) {
    throw new Error(
      "SAPO_PRODUCT_DETAIL_PATH phải chứa {id}",
    );
  }

  return productDetailPathTemplate
    .replace(
      "{id}",
      encodeURIComponent(
        normalizedProductId,
      ),
    );
}

function validateProductPayload(
  payload,
) {
  if (
    !payload ||
    typeof payload !==
      "object" ||
    Array.isArray(payload)
  ) {
    throw new Error(
      "Payload SAPO không hợp lệ",
    );
  }

  if (
    !payload.product ||
    typeof payload
      .product !==
      "object"
  ) {
    throw new Error(
      "Payload SAPO phải có trường product",
    );
  }
}

function normalizeInventoryQuantity(
  value,
) {
  if (
    value === undefined ||
    value === null ||
    value === ""
  ) {
    throw new Error(
      "Số lượng tồn kho không được để trống",
    );
  }

  const quantity =
    Number(value);

  if (
    !Number.isFinite(
      quantity,
    )
  ) {
    throw new Error(
      "Số lượng tồn kho không hợp lệ",
    );
  }

  if (quantity < 0) {
    throw new Error(
      "Số lượng tồn kho không được nhỏ hơn 0",
    );
  }

  return quantity;
}

/**
 * ========================================
 * KIỂM TRA KẾT NỐI
 * ========================================
 */

export async function testSapoConnection() {
  const response =
    await sapoClient.get(
      productsPath,
      {
        params: {
          page: 1,
          limit: 1,
        },
      },
    );

  const products =
    extractProducts(
      response.data,
    );

  return {
    connected: true,

    httpStatus:
      response.status,

    productsReceived:
      products.length,

    totalProducts:
      extractTotal(
        response.data,
        response.headers,
      ),

    sampleProduct:
      products[0] ||
      null,

    responseShape: {
      topLevelKeys:
        response.data &&
        typeof response.data ===
          "object"
          ? Object.keys(
              response.data,
            )
          : [],
    },
  };
}

/**
 * ========================================
 * DANH SÁCH SẢN PHẨM
 * ========================================
 */

export async function getSapoProducts({
  page = 1,
  limit = 20,
} = {}) {
  const safePage =
    Math.max(
      Number(page) || 1,
      1,
    );

  const safeLimit =
    Math.min(
      Math.max(
        Number(limit) || 20,
        1,
      ),
      250,
    );

  const response =
    await sapoClient.get(
      productsPath,
      {
        params: {
          page:
            safePage,

          limit:
            safeLimit,
        },
      },
    );

  const products =
    extractProducts(
      response.data,
    );

  return {
    products,

    pagination: {
      page:
        safePage,

      limit:
        safeLimit,

      returned:
        products.length,

      total:
        extractTotal(
          response.data,
          response.headers,
        ),
    },

    metadata: {
      httpStatus:
        response.status,

      responseKeys:
        response.data &&
        typeof response.data ===
          "object"
          ? Object.keys(
              response.data,
            )
          : [],
    },
  };
}

/**
 * ========================================
 * CHI TIẾT SẢN PHẨM
 * ========================================
 */

export async function getSapoProductById(
  productId,
) {
  const response =
    await sapoClient.get(
      buildProductDetailPath(
        productId,
      ),
    );

  return extractProduct(
    response.data,
  );
}

/**
 * ========================================
 * TÌM SẢN PHẨM THEO SKU
 * ========================================
 */

export async function findSapoProductBySku(
  sku,
  {
    maxPages = 100,
    limit = 100,
  } = {},
) {
  const normalizedSku =
    String(
      sku || "",
    ).trim();

  if (!normalizedSku) {
    throw new Error(
      "SKU không hợp lệ",
    );
  }

  const safeMaxPages =
    Math.min(
      Math.max(
        Number(maxPages) ||
          100,
        1,
      ),
      1000,
    );

  const safeLimit =
    Math.min(
      Math.max(
        Number(limit) ||
          100,
        1,
      ),
      250,
    );

  for (
    let page = 1;
    page <=
    safeMaxPages;
    page += 1
  ) {
    const result =
      await getSapoProducts({
        page,

        limit:
          safeLimit,
      });

    const matchedProduct =
      result.products.find(
        (product) =>
          productContainsSku(
            product,
            normalizedSku,
          ),
      ) || null;

    if (matchedProduct) {
      return {
        found: true,

        product:
          matchedProduct,

        productId:
          getSapoProductId(
            matchedProduct,
          ),

        sku:
          normalizedSku,

        pageFound:
          page,
      };
    }

    if (
      result.products
        .length <
      safeLimit
    ) {
      break;
    }
  }

  return {
    found: false,
    product: null,
    productId: null,
    sku: normalizedSku,
    pageFound: null,
  };
}

/**
 * ========================================
 * TẠO SẢN PHẨM
 * ========================================
 */

export async function createSapoProduct(
  payload,
) {
  validateProductPayload(
    payload,
  );

  const response =
    await sapoClient.post(
      productsPath,
      payload,
    );

  const product =
    extractProduct(
      response.data,
    );

  if (!product) {
    throw new Error(
      "SAPO không trả về dữ liệu sản phẩm sau khi tạo",
    );
  }

  return product;
}

/**
 * ========================================
 * CẬP NHẬT SẢN PHẨM
 * ========================================
 */

export async function updateSapoProduct(
  productId,
  payload,
) {
  validateProductPayload(
    payload,
  );

  const response =
    await sapoClient.put(
      buildProductDetailPath(
        productId,
      ),
      payload,
    );

  const product =
    extractProduct(
      response.data,
    );

  if (!product) {
    throw new Error(
      "SAPO không trả về dữ liệu sản phẩm sau khi cập nhật",
    );
  }

  return product;
}

/**
 * ========================================
 * CHỈ CẬP NHẬT TỒN KHO
 * ========================================
 *
 * Chỉ gửi ID biến thể và số lượng tồn.
 * Không gửi tên, giá, ảnh hoặc mô tả.
 */

export async function updateSapoProductInventory(
  productId,
  variants,
) {
  const normalizedProductId =
    String(
      productId || "",
    ).trim();

  if (!normalizedProductId) {
    throw new Error(
      "SAPO Product ID không hợp lệ",
    );
  }

  if (
    !Array.isArray(
      variants,
    ) ||
    variants.length === 0
  ) {
    throw new Error(
      "Không có biến thể SAPO để cập nhật tồn kho",
    );
  }

  const normalizedVariants =
    variants.map(
      (
        variant,
        index,
      ) => {
        const variantId =
          String(
            variant?.id ||
            variant
              ?.variantId ||
            "",
          ).trim();

        const sku =
          String(
            variant?.sku ||
            "",
          ).trim();

        if (!variantId) {
          throw new Error(
            `Biến thể thứ ${
              index + 1
            } thiếu SAPO Variant ID`,
          );
        }

        const quantity =
          normalizeInventoryQuantity(
            variant
              ?.inventory_quantity ??
            variant?.quantity,
          );

        return {
          id:
            variantId,

          sku:
            sku ||
            null,

          inventoryQuantity:
            quantity,
        };
      },
    );

  const payloadVariants =
    normalizedVariants.map(
      (variant) => ({
        id:
          variant.id,

        [inventoryField]:
          variant
            .inventoryQuantity,
      }),
    );

  const payload = {
    product: {
      variants:
        payloadVariants,
    },
  };

  const response =
    await sapoClient.put(
      buildProductDetailPath(
        normalizedProductId,
      ),
      payload,
    );

  return {
    updated: true,

    productId:
      normalizedProductId,

    inventoryField,

    variants:
      normalizedVariants,

    requestPayload:
      payload,

    httpStatus:
      response.status,

    data:
      response.data ||
      null,
  };
}

/**
 * ========================================
 * XÓA SẢN PHẨM
 * ========================================
 */

export async function deleteSapoProduct(
  productId,
) {
  const normalizedProductId =
    String(
      productId || "",
    ).trim();

  if (!normalizedProductId) {
    throw new Error(
      "SAPO Product ID không hợp lệ",
    );
  }

  const response =
    await sapoClient.delete(
      buildProductDetailPath(
        normalizedProductId,
      ),
    );

  return {
    deleted: true,

    productId:
      normalizedProductId,

    httpStatus:
      response.status,

    data:
      response.data ||
      null,
  };
}

export default sapoClient;