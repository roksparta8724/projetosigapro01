/* eslint-disable react-refresh/only-export-components */
import { useTheme } from "next-themes";
import { Toaster as Sonner, toast } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      richColors
      position="bottom-right"
      closeButton
      visibleToasts={3}
      duration={6500}
      expand={false}
      toastOptions={{
        classNames: {
          toast:
            "group toast !rounded-xl !shadow-xl",
          description: "break-words",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted break-words",
        },
      }}
      {...props}
    />
  );
};

export { Toaster, toast };
