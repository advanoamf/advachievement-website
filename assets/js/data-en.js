// ===== English site (/en/) — loaded after data.js, overrides only what differs =====
(function () {
  const S = window.SITE;

  // Delivered-duty-paid (DDP) price per pin by region: includes one design (mold), air delivery to one address and all import taxes & duties.
  // Rendered by quote-en.js. "to: null" = and above.
  S.regions = {
    eu: { label: "Europe", currency: "€", code: "EUR", locale: "en-IE", rows: [
      { from: 20,  to: 29,   price: 11.50 },
      { from: 30,  to: 39,   price: 8.00 },
      { from: 40,  to: 49,   price: 6.25 },
      { from: 50,  to: 69,   price: 5.25 },
      { from: 70,  to: 99,   price: 3.80 },
      { from: 100, to: 199,  price: 2.70 },
      { from: 200, to: null, price: 1.65 }
    ] },
    us: { label: "United States", currency: "$", code: "USD", locale: "en-US", rows: [
      { from: 20,  to: 29,   price: 12.45 },
      { from: 30,  to: 39,   price: 8.65 },
      { from: 40,  to: 49,   price: 6.75 },
      { from: 50,  to: 69,   price: 5.70 },
      { from: 70,  to: 99,   price: 4.10 },
      { from: 100, to: 199,  price: 2.95 },
      { from: 200, to: null, price: 1.80 }
    ] }
  };

  // No stock pins on the English site.
  S.products = [];

  S.sources = { ig: "Instagram", fb: "Facebook" };

  // Text used by main.js
  S.t = {
    hi: "Hi",
    currency: "$",
    locale: "en-US",
    enlarge: "Enlarge: ",
    cameVia: (name) => ` (via ${name})`,
    minimum: (n) => `Minimum ${n} pins`,
    total: (sum, each) => `<strong>${sum}</strong> total · ${each} per pin · shipping quoted separately`
  };

  const alts = {
    "houston.webp": "Bnei Akiva Houston pin",
    "montreal.webp": "Bnei Akiva Montreal pin",
    "kfar-yona.webp": "Bnei Akiva Kfar Yona chapter pin",
    "ir-imperia.webp": "Ayara Imperia 2023 pin",
    "hazorim.webp": "Bnei Akiva Hazorim chapter pin",
    "sisu.webp": "Sisu et Yerushalayim pin",
    "kfar-eldad.webp": "Bnei Akiva Kfar Eldad chapter pin",
    "kiryat-shmuel.webp": "Bnei Akiva Kiryat Shmuel chapter pin",
    "shabbat-ola.webp": "Shabbat Ola 2023 pin",
    "ramaa.webp": "Bnei Akiva Rama chapter pin",
    "shomron.webp": "Bnei Akiva Shomron pin",
    "shevet-reim.webp": "Shevet Reim wing pin",
    "shevet-kaveh.webp": "Shevet Kaveh wing pin",
    "shevet-haim.webp": "Shevet Haim wing pin",
    "amikam.webp": "Shevet Amikam wing pin",
    "bonim.webp": "Tzevet HaBonim wing pin",
    "ba-black.webp": "Black Bnei Akiva pin",
    "afik.webp": "Shachbag Afik shield pin with a panther",
    "mega.webp": "Mega pin with a Star of David, heart and wing",
    "kaveh-ariel.webp": "Kaveh Ariel wing pin with a panda",
    "nirit.webp": "Nirit wing pin",
    "wings-a.webp": "Silver wing pin with the letter A",
    "shrulik.webp": "Srulik character pin",
    "shrulikim.webp": "Srulik pins",
    "eshkol-or-rehovot.webp": "Eshkol ORT Rehovot pin",
    "ordim-hadar.webp": "Custom round pin with a lion",
    "green-mask.webp": "Custom green masked character pin"
  };

  // Overseas work first, then the rest in the usual order.
  const first = ["houston.webp", "montreal.webp"];
  S.gallery = [
    ...first.map((f) => S.gallery.find((g) => g.img === f)),
    ...S.gallery.filter((g) => !first.includes(g.img))
  ].map((g) => ({ ...g, alt: alts[g.img] || "Bnei Akiva chapter pin" }));
})();
