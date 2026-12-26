import { isNativeShell } from "@/lib/platform";
import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  isNativeShell
    ? "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-[18px] [&_svg]:shrink-0"
    : "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-control)] text-sm font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-[18px] [&_svg]:shrink-0 [&_svg]:stroke-[1.75]",
  {
    variants: {
      variant: {
        default: isNativeShell
          ? "bg-primary text-primary-foreground hover:bg-primary-hover"
          : "bg-primary text-primary-foreground hover:bg-primary-hover shadow-sm",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline: isNativeShell
          ? "border border-input bg-background hover:bg-accent hover:text-accent-foreground"
          : "border border-input bg-card hover:border-ring/50 hover:bg-brand-wine/70 hover:text-foreground",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        google: isNativeShell
          ? "border border-google-border bg-google text-google-foreground hover:border-google-border hover:bg-google-hover hover:text-google-foreground"
          : "rounded-xl border border-google-border bg-google text-google-foreground hover:border-google-border hover:bg-google-hover hover:text-google-foreground",
        ghost: isNativeShell
          ? "hover:bg-accent hover:text-accent-foreground"
          : "rounded-xl hover:bg-brand-wine/60 hover:text-foreground",
        link: "text-primary-text underline-offset-4 hover:underline",
      },
      size: {
        default: "min-h-10 px-4 py-2 max-md:min-h-[var(--touch-min)]",
        sm: "min-h-9 px-3 text-sm max-md:min-h-11",
        lg: "min-h-11 px-6",
        icon: "size-10 max-md:size-[var(--touch-min)]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        data-variant={variant ?? "default"}
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
