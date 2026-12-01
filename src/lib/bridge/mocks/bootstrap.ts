if (typeof localStorage !== "undefined" && !localStorage.getItem("epigraph-first-run")) {
  localStorage.setItem(
    "epigraph-first-run",
    JSON.stringify({ version: 1, status: "complete", step: "complete", path: "fresh" }),
  );
}
