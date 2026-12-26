"use client";

import { Eye, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";

type PasswordFieldProps = Omit<ComponentProps<typeof Field>, "type" | "ltr" | "adornment">;

/**
 * A password input with a button that shows or hides what was typed. The value reads left to
 * right and the button stays on the left in both languages, so nothing jumps between them.
 */
export function PasswordField(props: PasswordFieldProps) {
  const t = useTranslations("auth");
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <Field
      {...props}
      type={visible ? "text" : "password"}
      ltr
      // A visible password is still a password: no spelling service, no automatic capitals.
      spellCheck={false}
      autoCapitalize="none"
      autoCorrect="off"
      adornment={
        <Button
          variant="ghost"
          size="icon"
          className="absolute left-0.5 top-0.5"
          aria-label={visible ? t("hidePassword") : t("showPassword")}
          aria-controls={props.id}
          onClick={() => setVisible((shown) => !shown)}
        >
          <Icon aria-hidden />
        </Button>
      }
    />
  );
}
