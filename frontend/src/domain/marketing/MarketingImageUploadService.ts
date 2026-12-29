/**
 * Serviço OOP para pré-validação binária e upload assíncrono com progresso real (%)
 * da imagem opcional de compartilhamento em redes sociais e links UTM (Regras 05 e 06).
 */

import { AsyncActivityBus } from "@/domain/ui/AsyncFeedbackTracker";

const MAX_SOCIAL_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export interface UploadedSocialImagePayload {
  sha256: string;
  mime: string;
  size_bytes: number;
  imagem_social_url: string;
  imagem_social_preview_url: string;
}

export class MarketingImageUploadService {
  static async validateClientMagicBytes(file: File): Promise<string | null> {
    if (file.size === 0) {
      return "O arquivo de imagem selecionado está vazio (0 bytes).";
    }
    if (file.size > MAX_SOCIAL_IMAGE_BYTES) {
      return "A imagem excede o limite máximo de 5 MB. Utilize PNG, JPG ou WebP otimizado.";
    }

    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const isPng =
      head.length >= 8 &&
      head[0] === 0x89 &&
      head[1] === 0x50 &&
      head[2] === 0x4e &&
      head[3] === 0x47;
    const isJpeg =
      head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    const isWebp =
      head.length >= 12 &&
      head[0] === 0x52 &&
      head[1] === 0x49 &&
      head[2] === 0x46 &&
      head[3] === 0x46 &&
      head[8] === 0x57 &&
      head[9] === 0x45 &&
      head[10] === 0x42 &&
      head[11] === 0x50;

    if (!isPng && !isJpeg && !isWebp) {
      return "Formato não permitido: selecione apenas imagem PNG, JPG/JPEG ou WebP válido.";
    }
    return null;
  }

  static uploadWithProgress(params: {
    file: File;
    onProgress: (percent: number) => void;
  }): Promise<UploadedSocialImagePayload> {
    const { file, onProgress } = params;
    const activityToken = AsyncActivityBus.begin("Enviando imagem de compartilhamento...");

    return new Promise<UploadedSocialImagePayload>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const formData = new FormData();
      formData.append("arquivo", file, file.name || "compartilhamento.png");

      xhr.open("POST", "/api/gestao/marketing/upload-imagem", true);

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          const pct = Math.min(95, Math.max(5, Math.round((ev.loaded / ev.total) * 90)));
          onProgress(pct);
        }
      };

      xhr.onload = () => {
        AsyncActivityBus.end(activityToken);
        let parsed: Record<string, unknown> = {};
        try {
          parsed = xhr.responseText
            ? (JSON.parse(xhr.responseText) as Record<string, unknown>)
            : {};
        } catch {
          parsed = { detail: "Resposta inesperada ao enviar imagem social." };
        }

        if (xhr.status >= 200 && xhr.status < 300 && typeof parsed.sha256 === "string") {
          onProgress(100);
          resolve({
            sha256: parsed.sha256,
            mime: String(parsed.mime || "image/png"),
            size_bytes: Number(parsed.size_bytes || file.size),
            imagem_social_url: String(
              parsed.imagem_social_url || `/api/marketing/midia/${parsed.sha256}`
            ),
            imagem_social_preview_url: String(
              parsed.imagem_social_preview_url ||
                `/api/gestao/marketing/midia/${parsed.sha256}`
            ),
          });
          return;
        }

        reject(
          new Error(
            typeof parsed.detail === "string"
              ? parsed.detail
              : `Falha ao enviar imagem (HTTP ${xhr.status}).`
          )
        );
      };

      xhr.onerror = () => {
        AsyncActivityBus.end(activityToken);
        reject(new Error("Erro de conexão ao enviar a imagem de compartilhamento."));
      };

      onProgress(5);
      xhr.send(formData);
    });
  }
}
