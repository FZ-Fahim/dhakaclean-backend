import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";
import { connectDB } from "../config/db";
import { WasteCategory } from "../models/WasteCategory";
import { ServiceArea } from "../models/ServiceArea";
import { RecyclingCenter } from "../models/RecyclingCenter";

const categories = [
  {
    name: "Plastic & PET Bottles",
    slug: "plastic-pet-bottles",
    description:
      "Clean PET bottles, HDPE containers, food-grade plastic packaging, and household plastic items collected across Dhaka.",
    image:
      "https://images.unsplash.com/photo-1605600659908-0ef719419d41?auto=format&fit=crop&w=800&q=80",
    examples: [
      "Mineral water PET bottles",
      "Shampoo & detergent HDPE jugs",
      "Food containers & takeaway tubs",
      "Clean polybags & shrink wrap",
    ],
    pricePerKg: 20,
    isActive: true,
  },
  {
    name: "Paper & Cardboard",
    slug: "paper-cardboard",
    description:
      "Dry newspapers, office documents, corrugated delivery cartons, books, and kraft paper ready for pulping and reuse.",
    image:
      "https://images.unsplash.com/photo-1589634749000-1e72ec00a13f?auto=format&fit=crop&w=800&q=80",
    examples: [
      "Corrugated shipping boxes",
      "Newspapers & magazines",
      "Office printer paper & notebooks",
      "Paperboard food cartons",
    ],
    pricePerKg: 15,
    isActive: true,
  },
  {
    name: "E-Waste & Electronics",
    slug: "e-waste-electronics",
    description:
      "Safe dismantling and recovery of discarded electronics, cables, batteries, circuit boards, and small appliances.",
    image:
      "https://images.unsplash.com/photo-1550009158-9ebf69173e03?auto=format&fit=crop&w=800&q=80",
    examples: [
      "Broken smartphones & laptops",
      "Chargers, adapters & copper cables",
      "Old routers, keyboards & monitors",
      "Small kitchen appliances",
    ],
    pricePerKg: 45,
    isActive: true,
  },
  {
    name: "Glass & Bottles",
    slug: "glass-bottles",
    description:
      "Clear, green, and amber glass bottles and jars sorted carefully for cullet crushing and remelting.",
    image:
      "https://images.unsplash.com/photo-1532996122724-e3c354a0b15b?auto=format&fit=crop&w=800&q=80",
    examples: [
      "Beverage glass bottles",
      "Jam, pickle & sauce jars",
      "Cosmetic glass containers",
      "Non-contaminated lab glass",
    ],
    pricePerKg: 18,
    isActive: true,
  },
  {
    name: "Metal & Aluminum",
    slug: "metal-aluminum",
    description:
      "Beverage cans, tin containers, scrap iron, brass fittings, and aluminum frames collected for foundry recycling.",
    image:
      "https://images.unsplash.com/photo-1567393528677-d6adae7d4a0a?auto=format&fit=crop&w=800&q=80",
    examples: [
      "Aluminum soda cans",
      "Steel food tins & biscuit boxes",
      "Copper & brass scrap",
      "Old aluminum window frames",
    ],
    pricePerKg: 35,
    isActive: true,
  },
  {
    name: "Organic & Compostable",
    slug: "organic-compostable",
    description:
      "Kitchen vegetable scraps, garden trimmings, and market organic waste converted into nutrient-rich Dhaka urban compost.",
    image:
      "https://images.unsplash.com/photo-1542601906990-b4d3fb778b09?auto=format&fit=crop&w=800&q=80",
    examples: [
      "Fruit & vegetable peels",
      "Tea leaves & coffee grounds",
      "Garden leaves & plant trimmings",
      "Restaurant prep waste",
    ],
    pricePerKg: 12,
    isActive: true,
  },
];

const serviceAreas = [
  {
    name: "Gulshan",
    city: "Dhaka North",
    description: "Gulshan 1, Gulshan 2, and Niketan residential & commercial zones.",
    isActive: true,
  },
  {
    name: "Banani",
    city: "Dhaka North",
    description: "Banani DOHS, Kemal Ataturk Avenue, and surrounding blocks.",
    isActive: true,
  },
  {
    name: "Dhanmondi",
    city: "Dhaka South",
    description: "Dhanmondi Roads 1–27, Satmasjid Road, and Jigatola.",
    isActive: true,
  },
  {
    name: "Uttara",
    city: "Dhaka North",
    description: "Uttara Sectors 1–14, Jasimuddin, and Diabari.",
    isActive: true,
  },
  {
    name: "Mirpur",
    city: "Dhaka North",
    description: "Mirpur 1, 2, 6, 10, 11, 12, and Pallabi residential areas.",
    isActive: true,
  },
  {
    name: "Mohammadpur",
    city: "Dhaka North",
    description: "Lalmatia, Tajmahal Road, Iqbal Road, and Bosila.",
    isActive: true,
  },
  {
    name: "Bashundhara R/A",
    city: "Dhaka North",
    description: "Bashundhara Residential Area Blocks A–N.",
    isActive: true,
  },
  {
    name: "Motijheel",
    city: "Dhaka South",
    description: "Motijheel commercial hub, Dilkusha, and Paltan.",
    isActive: true,
  },
];

const recyclingCenters = [
  {
    name: "Tejgaon Plastic & E-Waste Hub",
    area: "Tejgaon",
    address: "Plot 42, Tejgaon Industrial Area, Dhaka 1208",
    contactPhone: "+880 1711-000101",
    acceptedTypes: ["Plastic & PET Bottles", "E-Waste & Electronics"],
    isActive: true,
  },
  {
    name: "Matuail Eco Recovery Facility",
    area: "Matuail",
    address: "Dhaka-Chattogram Highway, Matuail, Dhaka 1362",
    contactPhone: "+880 1711-000102",
    acceptedTypes: ["Organic & Compostable", "Glass & Bottles"],
    isActive: true,
  },
  {
    name: "Aminbazar Green Sorting Station",
    area: "Aminbazar",
    address: "Gabtoli-Aminbazar Link Road, Dhaka 1348",
    contactPhone: "+880 1711-000103",
    acceptedTypes: ["Paper & Cardboard", "Metal & Aluminum"],
    isActive: true,
  },
  {
    name: "Mirpur Circular Material Center",
    area: "Mirpur",
    address: "Section 11, Avenue 3, Mirpur, Dhaka 1216",
    contactPhone: "+880 1711-000104",
    acceptedTypes: ["Plastic & PET Bottles", "Paper & Cardboard", "Metal & Aluminum"],
    isActive: true,
  },
];

async function seed() {
  await connectDB();

  for (const cat of categories) {
    await WasteCategory.findOneAndUpdate({ slug: cat.slug }, cat, {
      upsert: true,
      new: true,
    });
  }
  console.log(`Seeded ${categories.length} waste categories`);

  for (const area of serviceAreas) {
    await ServiceArea.findOneAndUpdate({ name: area.name }, area, {
      upsert: true,
      new: true,
    });
  }
  console.log(`Seeded ${serviceAreas.length} Dhaka service areas`);

  for (const center of recyclingCenters) {
    await RecyclingCenter.findOneAndUpdate({ name: center.name }, center, {
      upsert: true,
      new: true,
    });
  }
  console.log(`Seeded ${recyclingCenters.length} Dhaka recycling centers`);

  await mongoose.disconnect();
  console.log("Seed completed successfully");
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
