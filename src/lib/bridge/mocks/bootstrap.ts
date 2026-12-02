if (typeof localStorage !== "undefined") {
  if (!localStorage.getItem("epigraph-store")) {
    localStorage.setItem("epigraph-store", JSON.stringify({}));
  }
  if (!localStorage.getItem("epigraph-first-run")) {
    localStorage.setItem(
      "epigraph-first-run",
      JSON.stringify({ version: 1, status: "complete", step: "complete", path: "fresh" }),
    );
  }
}

export {};
