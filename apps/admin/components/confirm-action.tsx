"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@repo/ui/components/alert-dialog";
import { Button } from "@repo/ui/components/button";
import { Spinner } from "@repo/ui/components/spinner";
import { useTransition, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

type ButtonProps = ComponentProps<typeof Button>;

/** Submits its form; shows progress and cannot be pressed twice. */
export function SubmitButton({ children, ...props }: ButtonProps) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      disabled={pending}
      data-pending={pending || undefined}
      {...props}
    >
      {pending && <Spinner aria-hidden />}
      {children}
    </Button>
  );
}

/** Asks first, then runs the Server Action with the given fields. */
export function ConfirmAction({
  action,
  fields,
  trigger,
  title,
  description,
  confirm,
  variant = "outline",
  size,
}: {
  action: (form: FormData) => Promise<void>;
  fields: Record<string, string>;
  trigger: ReactNode;
  title: string;
  description: ReactNode;
  confirm: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
}) {
  const [pending, startTransition] = useTransition();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          variant={variant}
          size={size}
          disabled={pending}
          data-pending={pending || undefined}
        >
          {pending && <Spinner aria-hidden />}
          {trigger}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() =>
              startTransition(() => {
                const form = new FormData();
                for (const [name, value] of Object.entries(fields)) {
                  form.set(name, value);
                }
                return action(form);
              })
            }
          >
            {confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
