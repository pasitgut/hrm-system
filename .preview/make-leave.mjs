import fs from "node:fs";

const shell = fs.readFileSync(new URL("./preview.html", import.meta.url), "utf8");

const day = (n, extra = "") => `<button class="grid h-9 place-items-center rounded-md text-xs transition-colors hover:bg-primary/10 ${extra}">${n}</button>`;

const main = `
        <main id="main-content" class="mx-auto w-full max-w-screen-2xl min-w-0 px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-7">
          <div class="hrm-page">
            <header class="hrm-page-header">
              <div class="min-w-0">
                <h1 class="hrm-page-title">การลา</h1>
                <p class="hrm-page-description">ตรวจสอบสิทธิ์ ยื่นคำขอ และติดตามการลาของคุณและทีม</p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <button class="inline-flex h-10 items-center gap-2 rounded-md border border-input bg-card px-4 text-sm font-medium hover:bg-secondary">ตั้งค่าโควตา</button>
                <button class="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"><svg class="ico"><use href="#i-plus"/></svg>ยื่นคำขอลา</button>
              </div>
            </header>

            <div role="status" class="flex items-start justify-between gap-3 rounded-md border border-status-success/30 bg-status-success/10 px-4 py-3 text-xs font-medium leading-5 text-status-success">
              <span>ส่งคำขอลาเรียบร้อยแล้ว รอการอนุมัติ</span>
              <button class="inline-flex h-9 items-center rounded-md px-2 text-xs font-medium hover:bg-black/5">ปิด</button>
            </div>

            <section aria-labelledby="leave-balance-heading" class="min-w-0">
              <div class="mb-3 flex flex-wrap items-end justify-between gap-2">
                <div class="flex min-w-0 items-start gap-2">
                  <div class="min-w-0">
                    <h2 id="leave-balance-heading" class="hrm-section-title">สิทธิ์วันลาคงเหลือของฉัน</h2>
                    <p class="hrm-section-description">โควต้าประจำปี</p>
                  </div>
                </div>
                <div class="flex flex-wrap items-center gap-2"><span class="text-xs text-muted-foreground">ปี 2569</span><button class="inline-flex h-10 items-center rounded-md border border-input bg-card px-3 text-xs font-medium hover:bg-secondary">ตั้งค่าโควตา</button></div>
              </div>
              <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <article class="min-w-0 rounded-xl border border-border bg-card p-4">
                  <div class="flex items-center justify-between gap-2"><div class="flex items-center gap-2"><span class="size-2.5 rounded-full bg-status-success" aria-hidden="true"></span><h3 class="text-sm font-medium leading-5">ลาพักร้อน</h3></div><span class="inline-flex w-fit items-center rounded-sm border border-transparent bg-muted px-1.5 py-0.5 text-xs font-medium leading-4 text-muted-foreground">8 วัน</span></div>
                  <div class="mt-4 flex items-baseline gap-2"><strong class="text-xl font-semibold tracking-tight">8</strong><span class="text-xs text-muted-foreground">วันคงเหลือ</span></div>
                  <p class="mt-1 text-xs leading-5 text-muted-foreground">ใช้ไป 4 จาก 12 วัน</p>
                  <div class="mt-3 h-1 overflow-hidden rounded-sm bg-muted" role="meter" aria-label="ใช้สิทธิ์ลาพักร้อนไป 33%" aria-valuemin="0" aria-valuemax="100" aria-valuenow="33"><div class="h-full bg-status-success" style="width: 33%"></div></div>
                </article>
                <article class="min-w-0 rounded-xl border border-border bg-card p-4">
                  <div class="flex items-center justify-between gap-2"><div class="flex items-center gap-2"><span class="size-2.5 rounded-full bg-status-warning" aria-hidden="true"></span><h3 class="text-sm font-medium leading-5">ลาป่วย</h3></div><span class="inline-flex w-fit items-center rounded-sm border border-transparent bg-muted px-1.5 py-0.5 text-xs font-medium leading-4 text-muted-foreground">12 วัน</span></div>
                  <div class="mt-4 flex items-baseline gap-2"><strong class="text-xl font-semibold tracking-tight">12</strong><span class="text-xs text-muted-foreground">วันคงเหลือ</span></div>
                  <p class="mt-1 text-xs leading-5 text-muted-foreground">ใช้ไป 18 จาก 30 วัน</p>
                  <div class="mt-3 h-1 overflow-hidden rounded-sm bg-muted" role="meter" aria-label="ใช้สิทธิ์ลาป่วยไป 60%" aria-valuemin="0" aria-valuemax="100" aria-valuenow="60"><div class="h-full bg-status-warning" style="width: 60%"></div></div>
                </article>
                <article class="min-w-0 rounded-xl border border-border bg-card p-4">
                  <div class="flex items-center justify-between gap-2"><div class="flex items-center gap-2"><span class="size-2.5 rounded-full bg-status-info" aria-hidden="true"></span><h3 class="text-sm font-medium leading-5">ลากิจ</h3></div><span class="inline-flex w-fit items-center rounded-sm border border-transparent bg-muted px-1.5 py-0.5 text-xs font-medium leading-4 text-muted-foreground">3 วัน</span></div>
                  <div class="mt-4 flex items-baseline gap-2"><strong class="text-xl font-semibold tracking-tight">3</strong><span class="text-xs text-muted-foreground">วันคงเหลือ</span></div>
                  <p class="mt-1 text-xs leading-5 text-muted-foreground">ใช้ไป 3 จาก 6 วัน</p>
                  <div class="mt-3 h-1 overflow-hidden rounded-sm bg-muted" role="meter" aria-label="ใช้สิทธิ์ลากิจไป 50%" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50"><div class="h-full bg-status-info" style="width: 50%"></div></div>
                </article>
                <article class="min-w-0 rounded-xl border border-border bg-card p-4">
                  <div class="flex items-center justify-between gap-2"><div class="flex items-center gap-2"><span class="size-2.5 rounded-full bg-status-danger" aria-hidden="true"></span><h3 class="text-sm font-medium leading-5">ลาคลอด</h3></div><span class="inline-flex w-fit items-center rounded-sm border border-transparent bg-muted px-1.5 py-0.5 text-xs font-medium leading-4 text-muted-foreground">98 วัน</span></div>
                  <div class="mt-4 flex items-baseline gap-2"><strong class="text-xl font-semibold tracking-tight">98</strong><span class="text-xs text-muted-foreground">วันคงเหลือ</span></div>
                  <p class="mt-1 text-xs leading-5 text-muted-foreground">ยังไม่ได้ใช้สิทธิ์</p>
                  <div class="mt-3 h-1 overflow-hidden rounded-sm bg-muted" role="meter" aria-label="ใช้สิทธิ์ลาคลอดไป 0%" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="h-full bg-status-danger" style="width: 0%"></div></div>
                </article>
              </div>
            </section>

            <section class="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(360px,0.95fr)]">
              <section class="min-w-0 overflow-hidden rounded-2xl border border-border/80 bg-card" aria-labelledby="leave-calendar-heading">
                <div class="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
                  <div><h2 id="leave-calendar-heading" class="text-lg font-medium leading-6">ปฏิทินวันลาของฉัน</h2><p class="mt-1 text-xs leading-5 text-muted-foreground">แสดงรายการที่อนุมัติแล้วและกำลังรออนุมัติ</p></div>
                  <div class="flex items-center gap-2"><button class="inline-flex size-10 items-center justify-center rounded-md border border-input bg-card hover:bg-secondary" aria-label="เดือนก่อนหน้า"><svg class="ico"><use href="#i-left"/></svg></button><span class="min-w-32 text-center text-sm font-semibold">ธันวาคม 2569</span><button class="inline-flex size-10 items-center justify-center rounded-md border border-input bg-card hover:bg-secondary" aria-label="เดือนถัดไป"><svg class="ico"><use href="#i-right"/></svg></button></div>
                </div>
                <div class="overflow-x-auto p-3 sm:p-4">
                  <div class="grid min-w-[320px] grid-cols-7 text-center text-[11px] font-semibold text-muted-foreground"><div class="py-2">อา</div><div class="py-2">จ</div><div class="py-2">อ</div><div class="py-2">พ</div><div class="py-2">พฤ</div><div class="py-2">ศ</div><div class="py-2">ส</div></div>
                  <div class="grid grid-cols-7 gap-1 text-center">
                    ${day(30, "text-muted-foreground/50")}${day(1)}${day(2)}${day(3)}${day(4)}${day(5)}${day(6)}
                    ${day(7)}${day(8)}${day(9)}${day(10)}${day(11)}${day(12)}${day(13)}
                    ${day(14, "bg-primary font-semibold text-primary-foreground hover:bg-primary")}${day(15)}${day(16, "font-semibold text-primary ring-1 ring-primary/40")}${day(17)}${day(18)}${day(19)}${day(20)}
                    ${day(21)}${day(22)}${day(23)}${day(24)}${day(25)}${day(26)}${day(27)}
                    ${day(28)}${day(29)}${day(30)}${day(31)}${day(1, "text-muted-foreground/50")}${day(2, "text-muted-foreground/50")}${day(3, "text-muted-foreground/50")}
                  </div>
                  <div class="mt-4 border-t border-border pt-3">
                    <div class="flex items-start justify-between gap-3">
                      <div class="min-w-0 text-xs leading-5"><p class="font-medium text-foreground">14 ธ.ค. 2569</p><p class="mt-0.5 text-muted-foreground">ณัฐกานต์ มีสุข · ลาพักร้อน / ปกรณ์ ใจดี · ลากิจ</p></div>
                      <div class="flex shrink-0 flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground"><span class="inline-flex items-center gap-1.5"><span class="size-2 rounded-full bg-status-success"></span>อนุมัติ</span><span class="inline-flex items-center gap-1.5"><span class="size-2 rounded-full bg-status-warning"></span>รออนุมัติ</span></div>
                    </div>
                  </div>
                </div>
              </section>

              <section class="min-w-0 overflow-hidden rounded-2xl border border-border/80 bg-card" aria-labelledby="leave-request-heading">
                <div class="flex items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
                  <div>
                    <div class="flex flex-wrap items-center gap-2"><h2 id="leave-request-heading" class="text-lg font-medium leading-6">คำขอลา</h2><span class="inline-flex w-fit items-center rounded-sm border border-transparent bg-status-warning/10 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-status-warning">2 รายการ</span></div>
                    <p class="mt-1 text-xs leading-5 text-muted-foreground">ตรวจสอบคำขอของพนักงานในทีม</p>
                  </div>
                  <button class="inline-flex h-10 items-center rounded-md border border-input bg-card px-3 text-xs font-medium hover:bg-secondary">ดูทั้งหมด</button>
                </div>
                <div class="flex flex-wrap gap-2 border-b border-border px-4 py-3 sm:px-5">
                  <button aria-pressed="true" class="inline-flex min-h-9 items-center gap-2 rounded-md border border-primary bg-primary px-3 text-xs font-medium text-primary-foreground">รออนุมัติ <span class="rounded-sm bg-primary-foreground/20 px-1.5 py-0.5 text-[11px] leading-4">2</span></button>
                  <button aria-pressed="false" class="inline-flex min-h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground">อนุมัติแล้ว <span class="rounded-sm bg-muted px-1.5 py-0.5 text-[11px] leading-4">1</span></button>
                  <button aria-pressed="false" class="inline-flex min-h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground">ไม่อนุมัติ <span class="rounded-sm bg-muted px-1.5 py-0.5 text-[11px] leading-4">0</span></button>
                </div>
                <div class="space-y-3 p-3 sm:p-4">
                  <article class="rounded-xl border border-border bg-card p-3">
                    <div class="flex items-start gap-3">
                      <span class="grid size-9 shrink-0 place-items-center rounded-md bg-primary/10 text-xs font-semibold text-primary">ณก</span>
                      <div class="min-w-0 flex-1">
                        <div class="flex flex-wrap items-center gap-2"><strong class="text-sm font-semibold text-foreground">ณัฐกานต์ มีสุข</strong><span class="inline-flex w-fit items-center rounded-sm border border-transparent bg-status-warning/10 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-status-warning">รออนุมัติ</span></div>
                        <p class="mt-1 text-xs leading-5 text-muted-foreground">ลาพักร้อน · 14–16 ธ.ค. 2569 · 3 วัน</p>
                        <p class="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">เดินทางต่างจังหวัดกับครอบครัว</p>
                      </div>
                    </div>
                    <div class="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3"><button class="inline-flex h-10 items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground">อนุมัติ</button><button class="inline-flex h-10 items-center justify-center rounded-md border border-input bg-card text-sm font-medium">ไม่อนุมัติ</button></div>
                  </article>
                  <article class="rounded-xl border border-border bg-card p-3">
                    <div class="flex items-start gap-3">
                      <span class="grid size-9 shrink-0 place-items-center rounded-md bg-primary/10 text-xs font-semibold text-primary">ปก</span>
                      <div class="min-w-0 flex-1">
                        <div class="flex flex-wrap items-center gap-2"><strong class="text-sm font-semibold text-foreground">ปกรณ์ ใจดี</strong><span class="inline-flex w-fit items-center rounded-sm border border-transparent bg-status-warning/10 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-status-warning">รออนุมัติ</span></div>
                        <p class="mt-1 text-xs leading-5 text-muted-foreground">ลากิจ · 18 ธ.ค. 2569 · 1 วัน</p>
                        <p class="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">ติดต่อราชการ</p>
                      </div>
                    </div>
                    <div class="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3"><button class="inline-flex h-10 items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground">อนุมัติ</button><button class="inline-flex h-10 items-center justify-center rounded-md border border-input bg-card text-sm font-medium">ไม่อนุมัติ</button></div>
                  </article>
                </div>
              </section>
            </section>

            <section aria-labelledby="leave-history-heading" class="min-w-0">
              <div class="mb-3 flex min-w-0 items-start gap-2">
                <div class="min-w-0">
                  <h2 id="leave-history-heading" class="hrm-section-title">ประวัติการลา</h2>
                  <p class="hrm-section-description">รายการคำขอทั้งหมดและสถานะล่าสุด</p>
                </div>
              </div>
              <div class="mb-3 flex flex-wrap gap-2">
                <button aria-pressed="true" class="inline-flex min-h-9 items-center gap-2 rounded-md border border-primary bg-primary px-3 text-xs font-medium text-primary-foreground">ทั้งหมด <span class="rounded-sm bg-primary-foreground/20 px-1.5 py-0.5 text-[11px] leading-4">4</span></button>
                <button aria-pressed="false" class="inline-flex min-h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground">รอจัดการ <span class="rounded-sm bg-muted px-1.5 py-0.5 text-[11px] leading-4">1</span></button>
                <button aria-pressed="false" class="inline-flex min-h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground">อนุมัติแล้ว <span class="rounded-sm bg-muted px-1.5 py-0.5 text-[11px] leading-4">2</span></button>
                <button aria-pressed="false" class="inline-flex min-h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground">ไม่อนุมัติ <span class="rounded-sm bg-muted px-1.5 py-0.5 text-[11px] leading-4">1</span></button>
              </div>
              <div class="overflow-hidden rounded-2xl border border-border/80 bg-card">
                <div class="overflow-x-auto">
                  <table class="hrm-data-table min-w-[820px]">
                    <thead><tr><th scope="col">วันที่ลา</th><th scope="col">ประเภท</th><th scope="col">จำนวนวัน</th><th scope="col">พนักงาน</th><th scope="col">เหตุผล</th><th scope="col">สถานะ</th><th scope="col" class="text-right">จัดการ</th></tr></thead>
                    <tbody>
                      <tr><td class="whitespace-nowrap text-xs text-foreground">14–16 ธ.ค. 2569</td><td class="text-xs text-muted-foreground">ลาพักร้อน</td><td class="text-xs text-muted-foreground">3 วัน</td><td class="text-xs text-foreground">ณัฐกานต์ มีสุข</td><td class="min-w-48 text-xs text-muted-foreground">เดินทางต่างจังหวัดกับครอบครัว</td><td><span class="inline-flex w-fit items-center rounded-sm border border-transparent bg-status-warning/10 px-1.5 py-0.5 text-xs font-medium leading-4 text-status-warning">รออนุมัติ</span></td><td class="text-right"><div class="inline-flex gap-1.5"><button class="inline-flex h-8 items-center rounded-md bg-secondary px-2.5 text-xs font-medium">แก้ไข</button><button class="inline-flex h-8 items-center rounded-md bg-destructive px-2.5 text-xs font-medium text-destructive-foreground">ยกเลิก</button></div></td></tr>
                      <tr><td class="whitespace-nowrap text-xs text-foreground">2 ธ.ค. 2569</td><td class="text-xs text-muted-foreground">ลาป่วย</td><td class="text-xs text-muted-foreground">1 วัน</td><td class="text-xs text-foreground">สมชาย วงศ์ไทย</td><td class="min-w-48 text-xs text-muted-foreground">มีไข้</td><td><span class="inline-flex w-fit items-center rounded-sm border border-transparent bg-status-success/10 px-1.5 py-0.5 text-xs font-medium leading-4 text-status-success">อนุมัติแล้ว</span></td><td class="text-right"><span class="text-xs text-muted-foreground">—</span></td></tr>
                      <tr><td class="whitespace-nowrap text-xs text-foreground">18 พ.ย. 2569</td><td class="text-xs text-muted-foreground">ลากิจ</td><td class="text-xs text-muted-foreground">1 วัน</td><td class="text-xs text-foreground">ปกรณ์ ใจดี</td><td class="min-w-48 text-xs text-muted-foreground">ติดต่อราชการ</td><td><span class="inline-flex w-fit items-center rounded-sm border border-transparent bg-status-success/10 px-1.5 py-0.5 text-xs font-medium leading-4 text-status-success">อนุมัติแล้ว</span></td><td class="text-right"><span class="text-xs text-muted-foreground">—</span></td></tr>
                      <tr><td class="whitespace-nowrap text-xs text-foreground">5 พ.ย. 2569</td><td class="text-xs text-muted-foreground">ลาพักร้อน</td><td class="text-xs text-muted-foreground">2 วัน</td><td class="text-xs text-foreground">อรัญญา ศรีทอง</td><td class="min-w-48 text-xs text-muted-foreground">ธุระส่วนตัว</td><td><span class="inline-flex w-fit items-center rounded-sm border border-transparent bg-status-danger/10 px-1.5 py-0.5 text-xs font-medium leading-4 text-status-danger">ไม่อนุมัติ</span></td><td class="text-right"><span class="text-xs text-muted-foreground">—</span></td></tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          </div>
        </main>`;

let html = shell.replace(/<main id="main-content"[\s\S]*?<\/main>/, main.trimStart());

html = html.replace(
  /<a href="#" aria-current="page" class="flex min-h-10 items-center gap-3 rounded-md bg-primary\/10 px-3 py-2 text-sm font-semibold text-primary"><svg class="ico"><use href="#i-users"\/><\/svg>พนักงาน<\/a>/,
  '<a href="#" class="flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"><svg class="ico"><use href="#i-users"/></svg>พนักงาน</a>',
);
html = html.replace(
  /<a href="#" class="flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"><svg class="ico"><use href="#i-calendar"\/><\/svg>วันลา<\/a>/,
  '<a href="#" aria-current="page" class="flex min-h-10 items-center gap-3 rounded-md bg-primary/10 px-3 py-2 text-sm font-semibold text-primary"><svg class="ico"><use href="#i-calendar"/></svg>วันลา</a>',
);
html = html.replace("<title>HRM redesign preview</title>", "<title>HRM leave redesign preview</title>");

fs.writeFileSync(new URL("./leave.html", import.meta.url), html);
console.log("wrote leave.html", html.length, "bytes");
