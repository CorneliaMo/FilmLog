"use server";
import { database, write, Conflict, history } from "../lib/store";
import { revalidatePath } from "next/cache";
import { z } from "zod";
export async function save(input: unknown) {
  try {
    const id = write(database(), input);
    revalidatePath("/", "layout");
    return { id };
  } catch (e) {
    return {
      error:
        e instanceof Conflict
          ? e.message
          : e instanceof z.ZodError
            ? "请检查必填项、数字和日期"
            : "保存失败，请稍后重试",
    };
  }
}
export async function more(roll?: number, kind?: string, cursor?: number) {
  return history(
    z.int().optional().parse(roll),
    z.string().optional().parse(kind),
    z.int().optional().parse(cursor),
  );
}
