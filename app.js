const listings = [
  {
    id: 1,
    title: "Villa lumineuse avec piscine",
    city: "Nice",
    type: "vente",
    price: 780000,
    priceLabel: "780 000 €",
    surface: 145,
    rooms: 5,
    beds: 4,
    image: "https://images.unsplash.com/photo-1613490493576-7fde63acd811?auto=format&fit=crop&w=1200&q=80",
    tag: "Vente"
  },
  {
    id: 2,
    title: "Appartement T3 centre-ville",
    city: "Lyon",
    type: "vente",
    price: 345000,
    priceLabel: "345 000 €",
    surface: 72,
    rooms: 3,
    beds: 2,
    image: "https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=1200&q=80",
    tag: "Vente"
  },
  {
    id: 3,
    title: "Maison familiale avec jardin",
    city: "Bordeaux",
    type: "vente",
    price: 495000,
    priceLabel: "495 000 €",
    surface: 120,
    rooms: 5,
    beds: 3,
    image: "https://images.unsplash.com/photo-1568605114967-8130f3a36994?auto=format&fit=crop&w=1200&q=80",
    tag: "Vente"
  },
  {
    id: 4,
    title: "Studio moderne proche métro",
    city: "Paris",
    type: "location",
    price: 1150,
    priceLabel: "1 150 € / mois",
    surface: 28,
    rooms: 1,
    beds: 1,
    image: "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=1200&q=80",
    tag: "Location"
  },
  {
    id: 5,
    title: "Loft contemporain rénové",
    city: "Marseille",
    type: "location",
    price: 1450,
    priceLabel: "1 450 € / mois",
    surface: 85,
    rooms: 3,
    beds: 2,
    image: "https://images.unsplash.com/photo-1493809842364-78817add7ffb?auto=format&fit=crop&w=1200&q=80",
    tag: "Location"
  },
  {
    id: 6,
    title: "Appartement vue mer",
    city: "Nice",
    type: "vente",
    price: 620000,
    priceLabel: "620 000 €",
    surface: 95,
    rooms: 4,
    beds: 3,
    image: "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1200&q=80",
    tag: "Vente"
  }
];

const listingsEl = document.getElementById("listings");
const countEl = document.getElementById("results-count");
const noResultsEl = document.getElementById("no-results");
const form = document.getElementById("search-form");
const typeSelect = document.getElementById("filter-type");
const citySelect = document.getElementById("filter-city");
const budgetSelect = document.getElementById("filter-budget");

function populateCities() {
  const cities = [...new Set(listings.map((l) => l.city))].sort();
  for (const city of cities) {
    const opt = document.createElement("option");
    opt.value = city;
    opt.textContent = city;
    citySelect.appendChild(opt);
  }
}

function matchesBudget(listing, budgetValue) {
  if (budgetValue === "tous") return true;
  const max = Number(budgetValue);
  if (listing.type === "location") {
    // Interprétation simple : budget max mensuel approximatif (max / 400)
    return listing.price <= Math.max(800, Math.round(max / 400));
  }
  return listing.price <= max;
}

function getFiltered() {
  const type = typeSelect.value;
  const city = citySelect.value;
  const budget = budgetSelect.value;
  return listings.filter((l) => {
    const typeOk = type === "tous" || l.type === type;
    const cityOk = city === "toutes" || l.city === city;
    const budgetOk = matchesBudget(l, budget);
    return typeOk && cityOk && budgetOk;
  });
}

function render(items) {
  listingsEl.innerHTML = items.map((l) => `
    <article class="card">
      <div class="card-media">
        <img src="${l.image}" alt="${l.title} à ${l.city}" loading="lazy">
        <span class="badge ${l.type}">${l.tag}</span>
      </div>
      <div class="card-body">
        <p class="price">${l.priceLabel}</p>
        <h3 class="card-title">${l.title}</h3>
        <p class="location">${l.city}</p>
        <div class="features">
          <span>${l.surface} m²</span>
          <span>${l.rooms} pièces</span>
          <span>${l.beds} ch.</span>
        </div>
      </div>
    </article>
  `).join("");

  countEl.textContent = `${items.length} bien${items.length > 1 ? "s" : ""} trouvé${items.length > 1 ? "s" : ""}`;
  noResultsEl.hidden = items.length !== 0;
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  render(getFiltered());
  document.getElementById("biens").scrollIntoView({ behavior: "smooth", block: "start" });
});

// Mobile nav
const navToggle = document.querySelector(".nav-toggle");
const mainNav = document.getElementById("main-nav");
navToggle.addEventListener("click", () => {
  const open = mainNav.classList.toggle("open");
  navToggle.setAttribute("aria-expanded", open ? "true" : "false");
});
mainNav.querySelectorAll("a").forEach((a) => {
  a.addEventListener("click", () => {
    mainNav.classList.remove("open");
    navToggle.setAttribute("aria-expanded", "false");
  });
});

// Contact form (demo)
document.getElementById("contact-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const status = document.getElementById("form-status");
  status.textContent = "Merci ! Votre message a bien été pris en compte. Nous vous recontacterons rapidement.";
  e.target.reset();
});

document.getElementById("year").textContent = new Date().getFullYear();

populateCities();
render(listings);
