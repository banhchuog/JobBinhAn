"use client";

import { useMemo, useState } from "react";
import { Check, Inbox, List, Plus, Search, X } from "lucide-react";
import type { Job } from "@/types";
import { normalizeProjectSearch, summarizeProjects, type ProjectSummary } from "@/lib/project-summaries";

type Props = {
  jobs: Job[];
  onOpen: (name: string | null) => void;
  onCreate: (name: string) => void;
};

const filters = [
  ["all", "Mọi trạng thái"],
  ["open", "Còn việc"],
  ["unassigned", "Cần giao"],
  ["pending", "Chờ duyệt"],
  ["done", "Đã xong"],
] as const;
type Filter = typeof filters[number][0];

function matchesFilter(project: ProjectSummary, filter: Filter) {
  switch (filter) {
    case "open": return project.done < project.total;
    case "unassigned": return project.unassigned > 0;
    case "pending": return project.pending > 0;
    case "done": return project.done === project.total;
    default: return true;
  }
}

function ProjectTile({ project, onOpen, onCreate }: Omit<Props, "jobs"> & { project: ProjectSummary }) {
  const { name, done, total, pending, unassigned } = project;
  const title = name || "Chưa có dự án";
  const complete = done === total;
  const color = !name ? "text-slate-500" : complete ? "text-emerald-500" : pending ? "text-amber-500" : "text-blue-500";
  const description = [title, total + " việc", done + " đã xong", pending + " chờ duyệt", unassigned + " cần giao"].join(" · ");

  return (
    <li className="relative min-w-0">
      <button type="button" onClick={() => onOpen(name)} title={description} aria-label={description}
        className="group flex aspect-square w-full flex-col justify-between rounded-xl border border-slate-200 bg-white p-2.5 text-left shadow-xs transition hover:border-blue-400 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 sm:p-3">
        <span className={"flex h-6 w-7 items-center relative " + color} aria-hidden="true">
          {!name ? <Inbox className="size-6" /> : (
            <svg viewBox="0 0 28 24" className="w-full">
              <path fill="currentColor" d="M1 5a3 3 0 0 1 3-3h6l3.5 3.5H24a3 3 0 0 1 3 3V19a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3z" />
              <path fill="white" fillOpacity=".26" d="M1 11a3 3 0 0 1 3-3h20a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3z" />
            </svg>
          )}
          {name && complete && <Check className="absolute left-1.5 top-2 h-3.5 w-4 text-white" strokeWidth={3} />}
        </span>
        <span className="line-clamp-2 h-8 w-full text-[13px] leading-[1.23] font-semibold text-slate-900 [overflow-wrap:anywhere] group-hover:text-blue-700 sm:h-[35px] sm:text-sm sm:leading-[1.25]">{title}</span>
        <span className="block w-full">
          <span className={"block truncate text-[11px] leading-4 tabular-nums sm:text-xs " + (pending ? "font-medium text-amber-800" : complete ? "text-emerald-700" : "text-slate-600")}>
            {pending ? pending + " chờ duyệt" : complete ? total + " việc đã xong" : "Còn " + (total - done) + "/" + total + " việc"}
          </span>
          <span aria-hidden="true" className="mt-1 block h-1 overflow-hidden rounded-full bg-slate-100">
            <span className={"block h-full rounded-full bg-current " + color} style={{ width: (100 * done / total) + "%" }} />
          </span>
        </span>
      </button>
      {name && (
        <button type="button" onClick={() => onCreate(name)} title={"Giao việc cho dự án " + name}
          aria-label={"Giao việc cho dự án " + name}
          className="absolute top-1 right-1 grid size-8 place-items-center rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-blue-600 sm:top-2 sm:right-2">
          <Plus aria-hidden="true" className="size-4" strokeWidth={2.25} />
        </button>
      )}
    </li>
  );
}

export default function ProjectGrid({ jobs, onOpen, onCreate }: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const projects = useMemo(() => summarizeProjects(jobs), [jobs]);
  const search = normalizeProjectSearch(query);
  const visible = projects.filter(p => matchesFilter(p, filter) &&
    normalizeProjectSearch(p.name || "Chưa có dự án").includes(search));
  const count = visible.filter(p => p.name).length;

  return (
    <section aria-label="Danh sách dự án">
      <div className="mb-3 flex flex-wrap items-center gap-2 sm:mb-4 sm:gap-3">
        <h2 className="mr-auto flex items-center gap-1.5 text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
          Dự án <span aria-live="polite" className="text-sm font-medium tabular-nums text-slate-500">{count || (visible.length ? "" : 0)}</span>
        </h2>
        <div className="order-last flex w-full items-center gap-2 md:order-none md:w-auto">
          <div className="relative min-w-0 flex-1 md:w-52 lg:w-64">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-400" />
            <input value={query} onChange={e => setQuery(e.target.value)} aria-label="Tìm dự án" placeholder="Tìm dự án"
              onKeyDown={e => { if (e.key === "Escape") setQuery(""); }}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-9 text-base sm:text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
            {query && <button type="button" aria-label="Xoá tìm kiếm" onClick={() => setQuery("")} className="absolute inset-y-0 right-0 grid w-9 place-items-center text-slate-500 hover:text-slate-800"><X className="size-4" /></button>}
          </div>
          <select value={filter} aria-label="Lọc trạng thái dự án" onChange={e => setFilter(e.target.value as Filter)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700 focus:outline-blue-600">
            {filters.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        <button type="button" onClick={() => onOpen(null)} title="Danh sách việc và lịch quay"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
          <List className="size-4 max-[350px]:hidden" /><span>Tất cả việc</span>
        </button>
        <button type="button" onClick={() => onCreate("")}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-sm font-semibold text-white hover:bg-blue-700">
          <Plus className="size-4 max-[350px]:hidden" /> Giao việc
        </button>
      </div>
      {visible.length > 0 ? (
        <ul className="grid grid-cols-2 gap-2 min-[350px]:grid-cols-3 min-[480px]:grid-cols-4 sm:grid-cols-[repeat(auto-fill,minmax(128px,1fr))] sm:gap-3">
          {visible.map(project => <ProjectTile key={project.name} project={project} onOpen={onOpen} onCreate={onCreate} />)}
        </ul>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-600">
          {projects.length === 0 ? "Chọn Giao việc để thêm dự án đầu tiên." : <>
            <p>Không tìm thấy dự án phù hợp.</p>
            <button type="button" onClick={() => { setQuery(""); setFilter("all"); }} className="mt-2 font-semibold text-blue-700 hover:underline">Xoá bộ lọc</button>
          </>}
        </div>
      )}
    </section>
  );
}
