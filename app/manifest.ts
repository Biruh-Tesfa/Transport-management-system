import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Menaheriya Transport",
    short_name: "Menaheriya",
    description: "Regional transport booking and fleet dispatch",
    start_url: "/",
    display: "standalone",
    background_color: "#101d3d",
    theme_color: "#101d3d",
  };
}
