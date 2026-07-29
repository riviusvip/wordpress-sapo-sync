import "dotenv/config";

import axios from "axios";

const baseUrl = process.env.WC_BASE_URL?.replace(/\/+$/, "");
const consumerKey = process.env.WC_CONSUMER_KEY;
const consumerSecret = process.env.WC_CONSUMER_SECRET;

if (!baseUrl) {
  throw new Error("Thiếu WC_BASE_URL trong file .env");
}

if (!consumerKey) {
  throw new Error("Thiếu WC_CONSUMER_KEY trong file .env");
}

if (!consumerSecret) {
  throw new Error("Thiếu WC_CONSUMER_SECRET trong file .env");
}

const wooCommerceClient = axios.create({
  baseURL: `${baseUrl}/wp-json/wc/v3`,
  timeout: Number(process.env.WC_REQUEST_TIMEOUT_MS || 30000),

  auth: {
    username: consumerKey,
    password: consumerSecret,
  },

  headers: {
    Accept: "application/json",
    "Content-Type": "application/json",
  },
});

export async function testWooCommerceConnection() {
  const response = await wooCommerceClient.get("/products", {
    params: {
      page: 1,
      per_page: 1,
    },
  });

  return {
    connected: true,
    totalProducts: Number(response.headers["x-wp-total"] || 0),
    totalPages: Number(response.headers["x-wp-totalpages"] || 0),
    sampleProduct: response.data?.[0] || null,
  };
}

export async function getWooCommerceProducts({
  page = 1,
  perPage = 10,
  status,
} = {}) {
  const params = {
    page,
    per_page: perPage,
    orderby: "id",
    order: "asc",
  };

  if (status) {
    params.status = status;
  }

  const response = await wooCommerceClient.get("/products", {
    params,
  });

  return {
    products: response.data,
    pagination: {
      page,
      perPage,
      totalProducts: Number(response.headers["x-wp-total"] || 0),
      totalPages: Number(
        response.headers["x-wp-totalpages"] || 0,
      ),
    },
  };
}

export async function getWooCommerceProductById(productId) {
  const numericProductId = Number(productId);

  if (
    !Number.isInteger(numericProductId) ||
    numericProductId <= 0
  ) {
    throw new Error("WooCommerce Product ID không hợp lệ");
  }

  const response = await wooCommerceClient.get(
    `/products/${numericProductId}`,
  );

  return response.data;
}

export async function getWooCommerceVariations(productId) {
  const numericProductId = Number(productId);

  if (
    !Number.isInteger(numericProductId) ||
    numericProductId <= 0
  ) {
    throw new Error("WooCommerce Product ID không hợp lệ");
  }

  const variations = [];
  let page = 1;
  let totalPages = 1;

  do {
    const response = await wooCommerceClient.get(
      `/products/${numericProductId}/variations`,
      {
        params: {
          page,
          per_page: 100,
        },
      },
    );

    variations.push(...response.data);

    totalPages = Number(
      response.headers["x-wp-totalpages"] || 1,
    );

    page += 1;
  } while (page <= totalPages);

  return variations;
}

export default wooCommerceClient;