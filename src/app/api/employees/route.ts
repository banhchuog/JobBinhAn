import { NextResponse } from "next/server";
import { getAllEmployees, createEmployee, initSchema } from "@/lib/db";
import { Employee } from "@/types";

export async function GET(req: Request) {
  try {
    await initSchema();
    const params = new URL(req.url).searchParams;
    const employees = await getAllEmployees();
    if (params.get("directory") === "1") {
      return NextResponse.json(employees.filter(e => e.isActive !== false).map(({ id, name }) => ({ id, name })));
    }
    if (params.has("employeeId")) {
      return NextResponse.json(employees.filter(e => e.id === params.get("employeeId")));
    }
    return NextResponse.json(employees);
  } catch {
    return NextResponse.json({ error: "Không thể đọc dữ liệu" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    await initSchema();
    const body = await req.json();
    const employee: Employee = {
      id: Math.random().toString(36).substring(7),
      name: body.name,
      balance: 0,
    };
    return NextResponse.json(await createEmployee(employee), { status: 201 });
  } catch {
    return NextResponse.json({ error: "Không thể tạo nhân viên" }, { status: 500 });
  }
}
