export type ReaderFormat = "pdf" | "markdown" | "txt" | "docx" | "html";

export interface ReadingPosition {
  version: number;
  format: ReaderFormat;
  page?: number;
  scrollTop?: number;
  zoom?: number;
  updatedAt: string;
}

export class ReaderService {
  /**
   * Securely reads original document bytes from the managed vault by document ID.
   */
  public static async readDocumentBytes(documentId: string): Promise<Uint8Array> {
    const { invoke } = await import("@tauri-apps/api/core");
    const buffer = await invoke<ArrayBuffer>("read_document_bytes", { documentId });
    return new Uint8Array(buffer);
  }

  public static async getReadingPosition(documentId: string): Promise<ReadingPosition | null> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<ReadingPosition | null>("get_reading_position", { documentId });
  }

  public static async saveReadingPosition(
    documentId: string,
    position: ReadingPosition
  ): Promise<void> {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke<void>("save_reading_position", { documentId, position });
  }

  public static async clearReadingPosition(documentId: string): Promise<void> {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke<void>("clear_reading_position", { documentId });
  }
}
