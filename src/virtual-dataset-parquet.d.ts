declare module "virtual:dataset-parquet" {
  export type DatasetTableName =
    | "schools"
    | "attribute_definitions"
    | "school_attributes"
    | "school_scores"
    | "school_clusters"
    | "rule_sources";

  export function getDatasetParquetBuffer(name: DatasetTableName): ArrayBuffer;
}
