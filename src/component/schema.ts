import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const vClientId = v.union(v.string(), v.number());

export default defineSchema({
  snapshots: defineTable({
    id: v.string(),
    version: v.number(),
    content: v.string(),
    // Optional shard key for partitioning/filtering documents
    shard: v.optional(v.string()),
  })
    .index("id_version", ["id", "version"])
    .index("by_shard", ["shard"])
    .searchIndex("search_content", {
      searchField: "content",
      filterFields: ["shard"],
    }),
  deltas: defineTable({
    id: v.string(),
    // The version of the last step.
    version: v.number(),
    clientId: vClientId,
    steps: v.array(v.string()),
  }).index("id_version", ["id", "version"]),
});
