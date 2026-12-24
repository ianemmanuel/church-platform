/** Whether the signed-in member is listed, and the name they would show. */
export interface DirectoryStatus {
  listed: boolean;
  displayName: string | null;
}

/** All that one member may learn about another. */
export interface DirectoryEntry {
  id: string;
  displayName: string;
}

export interface DirectoryListResponse {
  items: DirectoryEntry[];
  page: number;
  pageSize: number;
  total: number;
}
