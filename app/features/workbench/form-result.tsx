import { Alert } from "@mantine/core";
import { Check, CircleAlert } from "lucide-react";
import type { ActionResult } from "./workbench.server";

export function FormResult({ result }: { result?: ActionResult }) {
  if (!result) return null;
  return (
    <Alert
      icon={result.ok ? <Check size={17} /> : <CircleAlert size={17} />}
      color={result.ok ? "teal" : "red"}
      role={result.ok ? "status" : "alert"}
    >
      {result.message}
    </Alert>
  );
}
