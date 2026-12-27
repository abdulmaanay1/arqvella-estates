export function filterProperties(properties, filters = {}, saved = new Set()) {
  const {
    purpose = "All",
    area = "",
    type = "",
    budget = "",
    sort = "featured",
    savedOnly = false,
    keyword = "",
    beds = "",
  } = filters;
  const result = properties.filter(
    (property) =>
      (purpose === "All" || property.purpose === purpose) &&
      (!area || property.area === area) &&
      (!type || property.type === type) &&
      (!budget || property.price <= Number(budget)) &&
      (!savedOnly || saved.has(property.id)) &&
      (!beds || property.beds >= Number(beds)) &&
      (!keyword ||
        [
          property.name,
          property.area,
          property.type,
          property.description,
          ...property.features,
        ]
          .join(" ")
          .toLowerCase()
          .includes(keyword.trim().toLowerCase())),
  );
  if (sort === "low") result.sort((a, b) => a.price - b.price);
  if (sort === "high") result.sort((a, b) => b.price - a.price);
  if (sort === "size") result.sort((a, b) => b.size - a.size);
  return result;
}

export const formatPrice = (property) =>
  `AED ${property.price.toLocaleString("en-AE")}${property.purpose === "Rent" ? " / year" : ""}`;

export function validEnquiry(input, properties) {
  if (!input || typeof input !== "object") return false;
  return (
    typeof input.name === "string" &&
    input.name.trim().length > 1 &&
    input.name.length <= 100 &&
    typeof input.email === "string" &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) &&
    input.email.length <= 150 &&
    (input.property === "" ||
      properties.some((p) => p.id === input.property)) &&
    typeof input.message === "string" &&
    input.message.length <= 600 &&
    input.consent === true
  );
}
