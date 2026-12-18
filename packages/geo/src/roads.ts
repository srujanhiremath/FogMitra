import data from "../data/yamuna-expressway.json" with { type: "json" };
import { Route } from "./route.js";

/** Real geometry of a 17 km stretch of the Yamuna Expressway (source in the JSON). */
export const YAMUNA = {
  name: data.name,
  source: data.source,
  route: new Route(data.points.map(([lat, lon]) => ({ lat: lat!, lon: lon! }))),
};
