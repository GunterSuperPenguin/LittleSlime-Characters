import {
  Button,
  Container,
  FileInput,
  MantineProvider,
  Modal,
  NumberInput,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
  createTheme,
} from "@mantine/core";
import { Links, Meta, Outlet, Scripts, ScrollRestoration, isRouteErrorResponse, useRouteError } from "@remix-run/react";
import type { LinksFunction, MetaFunction } from "@remix-run/node";
import type { FormEvent, ReactNode } from "react";
import mantineStyles from "@mantine/core/styles.css?url";
import appStyles from "./styles/global.css?url";

const fontFamily = '"Segoe UI", system-ui, sans-serif';
const localizedValidation = {
  onInvalid({ currentTarget: input }: FormEvent<HTMLInputElement>) {
    if (input.validity.valueMissing) {
      input.setCustomValidity("Заполните это поле.");
    } else if (input.validity.patternMismatch) {
      input.setCustomValidity("Проверьте формат значения в этом поле.");
    }
  },
  onInput({ currentTarget: input }: FormEvent<HTMLInputElement>) {
    input.setCustomValidity("");
  },
};

const theme = createTheme({
  primaryColor: "violet",
  primaryShade: { light: 6, dark: 5 },
  colors: {
    dark: ["#f1edf6", "#d4cbdf", "#b3a9c4", "#9284a5", "#6d607e", "#4c405b", "#2c2438", "#211b2c", "#191423", "#130f1b"],
  },
  defaultRadius: "md",
  fontFamily,
  headings: { fontFamily },
  components: {
    Modal: Modal.extend({ defaultProps: { closeButtonProps: { "aria-label": "Закрыть" } } }),
    Select: Select.extend({ defaultProps: { clearButtonProps: { "aria-label": "Сбросить выбор" } } }),
    FileInput: FileInput.extend({ defaultProps: { clearButtonProps: { "aria-label": "Убрать выбранные файлы" } } }),
    TextInput: TextInput.extend({ defaultProps: localizedValidation }),
    NumberInput: NumberInput.extend({ defaultProps: localizedValidation }),
  },
});

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: mantineStyles },
  { rel: "stylesheet", href: appStyles },
];

export const meta: MetaFunction = () => [
  { title: "LittleSlime · Персонажи" },
  { name: "description", content: "Локальный лист персонажа и инвентарь для настольных ролевых игр." },
];

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru" data-mantine-color-scheme="dark">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="data:," />
        <Meta />
        <Links />
      </head>
      <body>
        <MantineProvider theme={theme} forceColorScheme="dark">{children}</MantineProvider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary() {
  const error = useRouteError();
  const missing = isRouteErrorResponse(error) && error.status === 404;

  return (
    <Container size="xs" py="xl">
      <Stack align="flex-start">
        <Title order={1}>{missing ? "Страница недоступна" : "Не удалось открыть LittleSlime"}</Title>
        <Text>{missing ? "Вернитесь к листу персонажа." : "Перезагрузите приложение. Если ошибка повторится, проверьте вывод в терминале."}</Text>
        <Button component="a" href="/">Открыть лист персонажа</Button>
      </Stack>
    </Container>
  );
}
