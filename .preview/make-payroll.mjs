import fs from "node:fs";

const shell = fs.readFileSync(new URL("./preview.html", import.meta.url), "utf8");

const main = `
        <main id="main-content" class="mx-auto w-full max-w-screen-2xl min-w-0 px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-7">
          <div class="hrm-page payroll-scope">
            <header class="hrm-page-header">
              <div class="min-w-0">
                <h1 class="hrm-page-title">เงินเดือน — งวด ก.ย. 2569</h1>
                <p class="hrm-page-description">ตัดรอบ 1–30 ก.ย. 2569 · จ่าย 5 ต.ค. 2569 · บริษัท ที.โฮม อินสเปคชั่น จำกัด · ปกส. 5% เพดาน ฿15,000 (สูงสุด ฿750)</p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <select class="h-10 w-36 rounded-md border border-input bg-background px-3 text-sm text-foreground hover:border-primary/50 focus:outline-none focus:ring-2 focus:ring-ring" aria-label="เลือกเดือนงวดเงินเดือน"><option>กันยายน</option><option>ตุลาคม</option></select>
                <select class="h-10 w-28 rounded-md border border-input bg-background px-3 text-sm text-foreground hover:border-primary/50 focus:outline-none focus:ring-2 focus:ring-ring" aria-label="เลือกปีงวดเงินเดือน"><option>2569</option><option>2570</option></select>
                <button class="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"><svg class="ico"><use href="#i-check"/></svg>ส่งอนุมัติ</button>
              </div>
            </header>

            <div class="flex gap-1 overflow-x-auto border-b border-border text-sm">
              <button class="inline-flex min-h-10 shrink-0 items-center gap-2 border-b-2 border-primary px-3 py-2 font-medium text-primary">คำนวณเงินเดือน <span class="rounded-sm bg-primary/10 px-1.5 py-0.5 text-[11px] leading-4">2</span></button>
              <button class="inline-flex min-h-10 shrink-0 items-center gap-2 border-b-2 border-transparent px-3 py-2 font-medium text-muted-foreground hover:text-foreground"><svg class="ico"><use href="#i-grid"/></svg>ตารางคำนวณรายงวด</button>
              <button class="inline-flex min-h-10 shrink-0 items-center gap-2 border-b-2 border-transparent px-3 py-2 font-medium text-muted-foreground hover:text-foreground"><svg class="ico"><use href="#i-calendar"/></svg>จัดการงวดเงินเดือน</button>
              <button class="inline-flex min-h-10 shrink-0 items-center gap-2 border-b-2 border-transparent px-3 py-2 font-medium text-muted-foreground hover:text-foreground"><svg class="ico"><use href="#i-file"/></svg>ออกสลิปเงินเดือน</button>
              <button class="inline-flex min-h-10 shrink-0 items-center gap-2 border-b-2 border-transparent px-3 py-2 font-medium text-muted-foreground hover:text-foreground"><svg class="ico"><use href="#i-chart"/></svg>รายงานภาษี &amp; สปส.</button>
            </div>

            <div class="space-y-5">
              <section class="min-w-0 overflow-hidden rounded-xl border border-border/80 bg-card p-4 sm:p-5">
                <div class="overflow-x-auto">
                  <ol aria-label="ขั้นตอนการทำเงินเดือนประจำงวด" class="flex min-w-[680px] items-center justify-between gap-2">
                    <li class="flex flex-1 items-center gap-2.5">
                      <div class="flex shrink-0 items-center gap-2.5">
                        <span class="grid size-8 shrink-0 place-items-center rounded-full border border-status-success/40 bg-status-success/15 text-status-success"><svg class="ico"><use href="#i-check"/></svg></span>
                        <div><p class="whitespace-nowrap text-xs font-semibold leading-4 text-foreground">รวบรวมข้อมูล</p><p class="whitespace-nowrap text-[11px] leading-4 text-status-success">เสร็จแล้ว</p></div>
                      </div>
                      <div aria-hidden="true" class="h-0.5 min-w-4 flex-1 rounded-full bg-status-success/40"></div>
                    </li>
                    <li class="flex flex-1 items-center gap-2.5">
                      <div class="flex shrink-0 items-center gap-2.5">
                        <span class="grid size-8 shrink-0 place-items-center rounded-full border border-status-success/40 bg-status-success/15 text-status-success"><svg class="ico"><use href="#i-check"/></svg></span>
                        <div><p class="whitespace-nowrap text-xs font-semibold leading-4 text-foreground">คำนวณ</p><p class="whitespace-nowrap text-[11px] leading-4 text-status-success">เสร็จแล้ว</p></div>
                      </div>
                      <div aria-hidden="true" class="h-0.5 min-w-4 flex-1 rounded-full bg-status-success/40"></div>
                    </li>
                    <li class="flex flex-1 items-center gap-2.5" aria-current="step">
                      <div class="flex shrink-0 items-center gap-2.5">
                        <span class="grid size-8 shrink-0 place-items-center rounded-full border border-primary bg-primary text-primary-foreground"><svg class="ico"><use href="#i-search"/></svg></span>
                        <div><p class="whitespace-nowrap text-xs font-semibold leading-4 text-foreground">ตรวจสอบ</p><p class="whitespace-nowrap text-[11px] leading-4 text-primary">กำลังดำเนินการ</p></div>
                      </div>
                      <div aria-hidden="true" class="h-0.5 min-w-4 flex-1 rounded-full bg-border"></div>
                    </li>
                    <li class="flex flex-1 items-center gap-2.5">
                      <div class="flex shrink-0 items-center gap-2.5">
                        <span class="grid size-8 shrink-0 place-items-center rounded-full border border-border bg-muted text-muted-foreground"><svg class="ico"><use href="#i-shield"/></svg></span>
                        <div><p class="whitespace-nowrap text-xs font-semibold leading-4 text-muted-foreground">อนุมัติ</p><p class="whitespace-nowrap text-[11px] leading-4 text-muted-foreground">รอ</p></div>
                      </div>
                      <div aria-hidden="true" class="h-0.5 min-w-4 flex-1 rounded-full bg-border"></div>
                    </li>
                    <li class="flex flex-1 items-center gap-2.5">
                      <div class="flex shrink-0 items-center gap-2.5">
                        <span class="grid size-8 shrink-0 place-items-center rounded-full border border-border bg-muted text-muted-foreground"><svg class="ico"><use href="#i-archive"/></svg></span>
                        <div><p class="whitespace-nowrap text-xs font-semibold leading-4 text-muted-foreground">ล็อกงวด</p><p class="whitespace-nowrap text-[11px] leading-4 text-muted-foreground">รอ</p></div>
                      </div>
                      <div aria-hidden="true" class="h-0.5 min-w-4 flex-1 rounded-full bg-border"></div>
                    </li>
                    <li class="flex items-center gap-2.5">
                      <div class="flex shrink-0 items-center gap-2.5">
                        <span class="grid size-8 shrink-0 place-items-center rounded-full border border-border bg-muted text-muted-foreground"><svg class="ico"><use href="#i-wallet"/></svg></span>
                        <div><p class="whitespace-nowrap text-xs font-semibold leading-4 text-muted-foreground">จ่าย &amp; สลิป</p><p class="whitespace-nowrap text-[11px] leading-4 text-muted-foreground">รอ</p></div>
                      </div>
                    </li>
                  </ol>
                </div>
              </section>

              <section aria-label="สรุปตัวเลขสำคัญประจำงวด" class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10.5rem),1fr))] gap-3">
                <article class="min-w-0 rounded-xl border border-border bg-card p-4 text-left sm:p-5">
                  <div class="flex items-center gap-2"><span class="grid size-8 shrink-0 place-items-center rounded-md bg-status-info/10 text-status-info"><svg class="ico"><use href="#i-users"/></svg></span><span class="min-w-0 truncate text-sm font-medium text-muted-foreground">พนักงานในงวด</span></div>
                  <p class="mt-2.5 text-3xl font-medium leading-10 tracking-tight text-foreground hrm-numeric">128</p>
                  <p class="mt-1 text-sm leading-5 text-muted-foreground">เข้าใหม่ 3 · ออก 1</p>
                </article>
                <article class="min-w-0 rounded-xl border border-border bg-card p-4 text-left sm:p-5">
                  <div class="flex items-center gap-2"><span class="grid size-8 shrink-0 place-items-center rounded-md bg-status-success/10 text-status-success"><svg class="ico"><use href="#i-wallet"/></svg></span><span class="min-w-0 truncate text-sm font-medium text-muted-foreground">รวมเงินได้ (Gross)</span></div>
                  <p class="mt-2.5 text-3xl font-medium leading-10 tracking-tight text-foreground hrm-numeric">฿8.4M</p>
                  <p class="mt-1 text-sm leading-5 text-status-success">+3.2% จากเดือนก่อน</p>
                </article>
                <article class="min-w-0 rounded-xl border border-border bg-card p-4 text-left sm:p-5">
                  <div class="flex items-center gap-2"><span class="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground"><svg class="ico"><use href="#i-shield"/></svg></span><span class="min-w-0 truncate text-sm font-medium text-muted-foreground">ภาษี + ประกันสังคม</span></div>
                  <p class="mt-2.5 text-3xl font-medium leading-10 tracking-tight text-foreground hrm-numeric">฿1.1M</p>
                  <p class="mt-1 text-sm leading-5 text-muted-foreground">นายจ้างสมทบ ปกส. ฿412K</p>
                </article>
                <article class="min-w-0 rounded-xl border border-border bg-card p-4 text-left sm:p-5">
                  <div class="flex items-center gap-2"><span class="grid size-8 shrink-0 place-items-center rounded-md bg-status-info/10 text-status-info"><svg class="ico"><use href="#i-wallet"/></svg></span><span class="min-w-0 truncate text-sm font-medium text-muted-foreground">จ่ายสุทธิ (Net)</span></div>
                  <p class="mt-2.5 text-3xl font-medium leading-10 tracking-tight text-foreground hrm-numeric">฿7.2M</p>
                  <p class="mt-1 text-sm leading-5 text-muted-foreground">โอน 5 ต.ค. 2569</p>
                </article>
                <button type="button" aria-pressed="false" class="min-w-0 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary/40 hover:bg-primary/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-5">
                  <div class="flex items-center gap-2"><span class="grid size-8 shrink-0 place-items-center rounded-md bg-status-warning/10 text-status-warning"><svg class="ico"><use href="#i-alert"/></svg></span><span class="min-w-0 truncate text-sm font-medium text-muted-foreground">รายการต้องตรวจสอบ</span></div>
                  <p class="mt-2.5 text-3xl font-medium leading-10 tracking-tight text-foreground hrm-numeric">6</p>
                  <p class="mt-1 text-sm leading-5 text-status-warning">ต้องยืนยันก่อนส่งอนุมัติ</p>
                </button>
              </section>

              <div class="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
                <section class="min-w-0 overflow-hidden rounded-xl border border-border/80 bg-card text-card-foreground">
                  <div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                    <div class="min-w-0">
                      <h2 class="text-lg font-medium leading-7 text-foreground">ผลคำนวณรายบุคคล</h2>
                      <p class="text-xs text-muted-foreground">แสดง 2 จาก 2 รายการ · คลิกแถวเพื่อดูรายละเอียด</p>
                    </div>
                    <div class="flex flex-wrap items-center gap-3">
                      <label class="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground"><input type="checkbox" class="size-4 rounded-[4px] accent-primary" />เฉพาะรายการที่ต้องตรวจสอบ</label>
                      <div class="relative w-full sm:w-52">
                        <svg class="ico absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"><use href="#i-search"/></svg>
                        <input aria-label="ค้นหาพนักงาน" placeholder="ค้นหา..." class="flex h-9 w-full rounded-md border border-input bg-background pl-9 pr-3 text-xs hover:border-primary/50 focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring" />
                      </div>
                    </div>
                  </div>
                  <div class="overflow-x-auto">
                    <table class="hrm-data-table min-w-[900px]">
                      <thead><tr><th scope="col">พนักงาน</th><th scope="col" class="text-right">เงินเดือน</th><th scope="col" class="text-right">OT</th><th scope="col" class="text-right">รวมเงินได้</th><th scope="col" class="text-right">ภาษี</th><th scope="col" class="text-right">ปกส.</th><th scope="col" class="text-right">สุทธิ</th><th scope="col" class="text-center">ตรวจสอบ</th></tr></thead>
                      <tbody>
                        <tr>
                          <td><div class="flex items-center gap-2.5"><span class="grid size-8 place-items-center rounded-lg bg-status-info/10 text-[11px] font-semibold text-status-info">วก</span><div><p class="text-sm font-medium text-foreground">วิภาวดี ศรีสุข</p><p class="text-xs text-muted-foreground">0001 · บุคคล</p></div></div></td>
                          <td class="text-right tabular-nums">฿45,000</td><td class="text-right tabular-nums">฿2,450</td><td class="text-right font-medium tabular-nums">฿47,450</td><td class="text-right tabular-nums text-status-danger">฿3,120</td><td class="text-right tabular-nums text-status-danger">฿750</td><td class="text-right font-semibold tabular-nums">฿43,580</td>
                          <td class="text-center"><button class="inline-flex h-7 items-center gap-1 rounded-md border border-status-success/30 bg-status-success/10 px-2 text-xs font-medium text-status-success"><svg class="ico"><use href="#i-check"/></svg>ยืนยันแล้ว</button></td>
                        </tr>
                        <tr class="bg-status-danger/5">
                          <td><div class="flex items-center gap-2.5"><span class="grid size-8 place-items-center rounded-lg bg-status-warning/10 text-[11px] font-semibold text-status-warning">ธม</span><div><p class="text-sm font-medium text-foreground">ธนากร มั่นคง</p><p class="text-xs text-muted-foreground">0002 · การเงิน</p></div></div></td>
                          <td class="text-right tabular-nums">฿38,000</td><td class="text-right tabular-nums">฿1,200</td><td class="text-right font-medium tabular-nums">฿39,200</td><td class="text-right tabular-nums text-status-danger">฿2,340</td><td class="text-right tabular-nums text-status-danger">฿750</td><td class="text-right font-semibold tabular-nums">฿36,110</td>
                          <td class="text-center"><button class="inline-flex h-7 items-center gap-1 rounded-md border border-status-danger/30 bg-status-danger/10 px-2 text-xs font-medium text-status-danger"><svg class="ico"><use href="#i-alert"/></svg>ข้อมูลไม่ครบ</button></td>
                        </tr>
                      </tbody>
                      <tfoot class="border-t bg-muted/50 font-medium"><tr><td class="font-semibold text-foreground">รวม (2 คน)</td><td class="text-right tabular-nums">฿83,000</td><td class="text-right tabular-nums">฿3,650</td><td class="text-right tabular-nums">฿86,650</td><td class="text-right tabular-nums text-status-danger">฿5,460</td><td class="text-right tabular-nums text-status-danger">฿1,500</td><td class="text-right tabular-nums text-foreground">฿79,690</td><td></td></tr></tfoot>
                    </table>
                  </div>
                </section>

                <div class="space-y-5">
                  <section class="min-w-0 overflow-hidden rounded-xl border border-border/80 bg-card p-4">
                    <div class="flex items-center justify-between gap-2"><h2 class="text-base font-medium text-foreground">โครงสร้างต้นทุน (บาท)</h2><span class="text-xs tabular-nums text-muted-foreground">฿9.1M</span></div>
                    <div class="mt-4 flex flex-col items-center">
                      <div class="relative size-40 rounded-full" style="background: conic-gradient(var(--chart-1) 0 52%, var(--chart-4) 52% 68%, var(--chart-2) 68% 82%, var(--chart-5) 82% 93%, var(--chart-3) 93% 100%)">
                        <div class="absolute inset-6 grid place-content-center rounded-full bg-card text-center"><span class="text-[11px] text-muted-foreground">ต้นทุนรวม</span><span class="text-sm font-semibold tabular-nums text-foreground">฿9.1M</span></div>
                      </div>
                      <ul class="mt-4 grid w-full grid-cols-2 gap-x-3 gap-y-2 text-xs">
                        <li class="flex items-center justify-between gap-1.5"><span class="flex items-center gap-1.5"><span class="size-2 rounded-full" style="background: var(--chart-1)"></span><span class="text-muted-foreground">เงินเดือนฐาน</span></span><span class="font-medium tabular-nums">52%</span></li>
                        <li class="flex items-center justify-between gap-1.5"><span class="flex items-center gap-1.5"><span class="size-2 rounded-full" style="background: var(--chart-4)"></span><span class="text-muted-foreground">OT</span></span><span class="font-medium tabular-nums">16%</span></li>
                        <li class="flex items-center justify-between gap-1.5"><span class="flex items-center gap-1.5"><span class="size-2 rounded-full" style="background: var(--chart-2)"></span><span class="text-muted-foreground">ค่าคอม/โบนัส</span></span><span class="font-medium tabular-nums">14%</span></li>
                        <li class="flex items-center justify-between gap-1.5"><span class="flex items-center gap-1.5"><span class="size-2 rounded-full" style="background: var(--chart-5)"></span><span class="text-muted-foreground">สวัสดิการ</span></span><span class="font-medium tabular-nums">11%</span></li>
                        <li class="flex items-center justify-between gap-1.5"><span class="flex items-center gap-1.5"><span class="size-2 rounded-full" style="background: var(--chart-3)"></span><span class="text-muted-foreground">ปกส. นายจ้าง</span></span><span class="font-medium tabular-nums">7%</span></li>
                      </ul>
                    </div>
                  </section>

                  <section class="min-w-0 overflow-hidden rounded-xl border border-border/80 bg-card p-4">
                    <div class="flex items-center justify-between gap-2"><h2 class="text-base font-medium text-foreground">ไฟล์ส่งออก &amp; รายงานตามกฎหมาย</h2></div>
                    <ul class="mt-3 space-y-2">
                      <li class="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs"><span class="flex min-w-0 items-center gap-2"><svg class="ico text-muted-foreground"><use href="#i-file"/></svg><span class="truncate font-medium">ใบสรุปจ่ายเงินเดือน (TJARUSCH)</span></span><span class="flex shrink-0 items-center gap-1.5 text-primary"><span class="font-medium">PDF</span><span class="text-border">|</span><span class="font-medium">XLSX</span></span></li>
                      <li class="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"><span class="flex min-w-0 items-center gap-2"><svg class="ico"><use href="#i-wallet"/></svg><span class="truncate font-medium">Bank file (โอนเงิน .txt)</span></span><span class="inline-flex shrink-0 items-center gap-1 text-[11px]"><svg class="ico"><use href="#i-archive"/></svg>รอล็อกงวด</span></li>
                      <li class="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs"><span class="flex min-w-0 items-center gap-2"><svg class="ico text-muted-foreground"><use href="#i-chart"/></svg><span class="truncate font-medium">Payroll Register (XLSX)</span></span><span class="shrink-0 font-medium text-primary">ดาวน์โหลด</span></li>
                    </ul>
                    <p class="mt-2.5 text-[11px] leading-4 text-muted-foreground">ไฟล์โอนเงินธนาคาร, ภ.ง.ด.1 และ สปส.1-10 จะเปิดให้ดาวน์โหลดเมื่ออนุมัติและล็อกงวดแล้ว</p>
                  </section>
                </div>
              </div>
            </div>
          </div>
        </main>`;

let html = shell.replace(/<main id="main-content"[\s\S]*?<\/main>/, main.trimStart());

// Mark payroll as the active sidebar item and restore employees to inactive.
html = html.replace(
  /<a href="#" aria-current="page" class="flex min-h-10 items-center gap-3 rounded-md bg-primary\/10 px-3 py-2 text-sm font-semibold text-primary"><svg class="ico"><use href="#i-users"\/><\/svg>พนักงาน<\/a>/,
  '<a href="#" class="flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"><svg class="ico"><use href="#i-users"/></svg>พนักงาน</a>',
);
html = html.replace(
  /<a href="#" class="flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"><svg class="ico"><use href="#i-wallet"\/><\/svg>เงินเดือน<\/a>/,
  '<a href="#" aria-current="page" class="flex min-h-10 items-center gap-3 rounded-md bg-primary/10 px-3 py-2 text-sm font-semibold text-primary"><svg class="ico"><use href="#i-wallet"/></svg>เงินเดือน</a>',
);
html = html.replace("<title>HRM redesign preview</title>", "<title>HRM payroll redesign preview</title>");
html = html.split("rounded-xl border border-border/80 bg-card").join("rounded-2xl border border-border/80 bg-card");
html = html.split("rounded-xl border border-border bg-card p-4 text-left sm:p-5").join("rounded-2xl border border-border bg-card p-4 text-left sm:p-5");

fs.writeFileSync(new URL("./payroll.html", import.meta.url), html);
console.log("wrote payroll.html", html.length, "bytes");
