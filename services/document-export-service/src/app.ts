import { Elysia } from "elysia";
import { createInternalAuthPlugin } from "@hrm/auth/elysia";
import { ExportFormatSchema } from "@hrm/contracts";
import { createRequestLoggerPlugin } from "@hrm/logger/elysia";
import { z } from "zod";
import { configurePdfMake, createPdfMakeBuffer } from "./pdfmake";
import { renderMeetingReportPdf, type MeetingExportPayload } from "./renderers/meeting-pdf";
import { renderMeetingReportXlsx } from "./renderers/meeting-xlsx";
import { registerSalaryRoutes } from "./salary-routes";
import { createExcel as createSalaryExcel, createPdf as createSalaryPdf, type ExportSlip } from "@hrm/salary-domain";
import { ASSETS_DIR } from "./pdfmake";

export type CreateDocumentExportAppOptions = {
  internalSecret?: () => string | undefined;
  disableRequestLogs?: boolean;
  coreApiUrl?: () => string | undefined;
  jwtSecret?: () => string | undefined;
  storageDirect?: import("@hrm/storage-direct").StorageDirectConfig;
};

const MeetingReportRequestSchema = z.object({
  format: ExportFormatSchema,
  scores: z.boolean().optional().default(false),
  fileName: z.string().optional(),
  data: z.object({
    meeting: z.object({
      id: z.string(),
      title: z.string(),
      notes: z.string().default(""),
      next_meeting_note: z.string().default(""),
      starts_at: z.string(),
      created_at: z.string(),
      location: z.string().default(""),
      chair: z.string().default(""),
      owner_name: z.string().default(""),
      demo: z.boolean().optional(),
    }),
    participants: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        position: z.string().default(""),
        checked_in_at: z.string().nullable(),
      }),
    ),
    topics: z.array(
      z.object({
        title: z.string(),
        details: z.string().default(""),
        resolution: z.string().default(""),
        status: z.enum(["pending", "approved", "followup"]),
        proposer_name: z.string().default(""),
      }),
    ),
    suggestions: z.array(
      z.object({
        author_name: z.string().default(""),
        topic_title: z.string().nullable().default(null),
        content: z.string(),
      }),
    ),
    evaluations: z.array(
      z.object({
        participant_id: z.string(),
        name: z.string(),
        position: z.string().default(""),
        score: z.number(),
        comment: z.string().default(""),
      }),
    ),
  }),
});

const GenericPdfMakeRequestSchema = z.object({
  definition: z.record(z.string(), z.unknown()),
  fileName: z.string().optional().default("document.pdf"),
});

export function createDocumentExportApp(options: CreateDocumentExportAppOptions = {}) {
  const app = new Elysia({ name: "document-export-service" });

  if (!options.disableRequestLogs) {
    app.use(createRequestLoggerPlugin("document-export-service"));
  }

  app.get("/health", () => {
    configurePdfMake();
    return {
      status: "ok",
      service: "document-export-service",
      fontsLoaded: true,
      chromiumFree: true,
      timestamp: new Date().toISOString(),
    };
  });

  registerSalaryRoutes(app, options);

  app.group("/v1/render", (group) =>
    group
      .use(createInternalAuthPlugin({ secret: options.internalSecret }))
      .post("/meeting-report", async ({ body, set }) => {
        const parsed = MeetingReportRequestSchema.safeParse(body);
        if (!parsed.success) {
          set.status = 400;
          return {
            success: false,
            error: parsed.error.issues[0]?.message ?? "Invalid meeting report payload",
            code: "INVALID_BODY",
          };
        }

        const { format, scores, data, fileName } = parsed.data;
        const baseName = fileName?.trim() || `T.HOME-${data.meeting.id.slice(0, 8)}`;

        if (format === "xlsx") {
          const buffer = await renderMeetingReportXlsx(data as MeetingExportPayload, scores);
          return new Response(new Uint8Array(buffer), {
            status: 200,
            headers: {
              "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              "Content-Disposition": `attachment; filename="${baseName}.xlsx"`,
              "Cache-Control": "no-store",
            },
          });
        }

        const pdfBuffer = await renderMeetingReportPdf(data as MeetingExportPayload, scores);
        return new Response(new Uint8Array(pdfBuffer), {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="${baseName}.pdf"`,
            "Cache-Control": "no-store",
          },
        });
      })
      .post("/salary-slips", async ({ body, set }) => {
        const parsed = z
          .object({
            format: ExportFormatSchema,
            items: z.array(z.record(z.string(), z.unknown())).min(1).max(10_000),
          })
          .safeParse(body);
        if (!parsed.success) {
          set.status = 400;
          return {
            success: false,
            error: parsed.error.issues[0]?.message ?? "Invalid salary slips payload",
            code: "INVALID_BODY",
          };
        }
        configurePdfMake();
        const items = parsed.data.items as unknown as ExportSlip[];
        const salaryDeps = { assetsDir: ASSETS_DIR, createPdfMakeBuffer };
        const buffer = parsed.data.format === "pdf"
          ? await createSalaryPdf(items, salaryDeps)
          : await createSalaryExcel(items, ASSETS_DIR);
        return new Response(new Uint8Array(buffer), {
          status: 200,
          headers: {
            "Content-Type": parsed.data.format === "pdf"
              ? "application/pdf"
              : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      })
      .post("/pdfmake", async ({ body, set }) => {
        const parsed = GenericPdfMakeRequestSchema.safeParse(body);
        if (!parsed.success) {
          set.status = 400;
          return {
            success: false,
            error: parsed.error.issues[0]?.message ?? "Invalid pdfmake definition",
            code: "INVALID_BODY",
          };
        }

        const pdfBuffer = await createPdfMakeBuffer(parsed.data.definition);
        return new Response(new Uint8Array(pdfBuffer), {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="${parsed.data.fileName}"`,
            "Cache-Control": "no-store",
          },
        });
      }),
  );

  return app;
}
