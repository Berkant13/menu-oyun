import { products } from "./menu-data.js";
import { gameUrl, menuUrl } from "./site-settings.js";
import "./style.css";

const productList = document.querySelector("#products");
const productTemplate = document.querySelector("#product-card");
const filters = document.querySelectorAll("[data-filter]");
const formatter = new Intl.NumberFormat("tr-TR", {
  style: "currency",
  currency: "TRY",
  minimumFractionDigits: 0,
});

const cards = products.map((product, index) => {
  const card = productTemplate.content.firstElementChild.cloneNode(true);
  const image = card.querySelector("img");
  if (index < 3) image.loading = "eager";
  image.src = `${import.meta.env.BASE_URL}images/${product.photo}`;
  card.querySelector("h3").textContent = product.name;
  card.querySelector(".product-price").textContent = formatter.format(product.price);
  card.querySelector(".product-body p").textContent = product.description;

  if (product.badge) {
    const badge = card.querySelector(".product-badge");
    badge.querySelector("span").textContent = product.badge;
    badge.hidden = false;
  }

  return card;
});
productList.append(...cards);

for (const filter of filters) {
  filter.addEventListener("click", () => {
    const category = filter.dataset.filter;
    for (const button of filters) {
      button.setAttribute("aria-pressed", String(button === filter));
    }

    let count = 0;
    cards.forEach((card, index) => {
      const visible = category === "all" || products[index].category === category;
      card.hidden = !visible;
      count += Number(visible);
    });
    document.querySelector("#filter-status").textContent = `${count} ürün gösteriliyor.`;
  });
}

const gamesMenu = document.querySelector(".games-menu");

if (gameUrl) {
  const link = document.querySelector("#game-link");
  link.href = gameUrl;
  link.hidden = false;
}

document.addEventListener("click", (event) => {
  if (gamesMenu.open && !gamesMenu.contains(event.target)) gamesMenu.open = false;
});

gamesMenu.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && gamesMenu.open) {
    gamesMenu.open = false;
    gamesMenu.querySelector("summary").focus();
  }
});

const qrDialog = document.querySelector("#qr-dialog");
const qrAddress = document.querySelector("#qr-address");
const qrImage = document.querySelector("#qr-image");
const qrDownload = document.querySelector("#qr-download");
const qrError = document.querySelector("#qr-error");

document.querySelector("[data-open-qr]").addEventListener("click", async () => {
  qrDialog.showModal();
  if (qrImage.hasAttribute("src")) return;

  try {
    const address = new URL(menuUrl || window.location.href);
    if (!menuUrl) {
      address.search = "";
      address.hash = "";
    }
    if (!["https:", "http:"].includes(address.protocol)) {
      throw new Error("http or https URL required");
    }

    qrAddress.href = address.href;
    qrAddress.textContent = address.href;
    const host = address.hostname;
    const isLocal = host === "localhost" || host.endsWith(".localhost")
      || host.startsWith("127.") || host === "[::1]" || host === "0.0.0.0";
    document.querySelector("#qr-local-note").hidden = !isLocal;

    const { default: qrcode } = await import("qrcode-generator");
    const code = qrcode(0, "M");
    code.addData(address.href);
    code.make();

    const svg = code.createSvgTag({ cellSize: 8, margin: 32 });
    const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    qrImage.src = svgUrl;
    qrDownload.href = svgUrl;
    qrImage.hidden = false;
    qrDownload.hidden = false;
    qrError.hidden = true;
  } catch {
    qrImage.hidden = true;
    qrDownload.hidden = true;
    qrError.hidden = false;
  }
});

qrDialog.addEventListener("click", (event) => {
  if (event.target === qrDialog) qrDialog.close();
});
