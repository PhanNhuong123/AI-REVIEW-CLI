export type MemoryCategory =
  | "Logic"
  | "Security"
  | "Performance"
  | "Style"
  | "Naming"
  | "Architecture"
  | "Testing"
  | "Other";

export type MemorySeverity = "High" | "Medium" | "Low";

export type Memory = {
  id: string;
  date: string;
  category: MemoryCategory;
  severity: MemorySeverity;
  tags: string[];
  context?: string;
  bad_code?: string;
  better_solution?: string;
  lesson: string;
};

export type MemoryStats = {
  level: number;
  exp: number;
  weaknesses: Record<string, number>;
};

export type MemoryDb = {
  version: number;
  stats: MemoryStats;
  memories: Memory[];
};
