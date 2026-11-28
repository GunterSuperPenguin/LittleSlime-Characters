import { Button, Container, MantineProvider, Stack, Text, Title, createTheme } from "@mantine/core";
import { Links, Meta, Outlet, Scripts, ScrollRestoration, isRouteErrorResponse, useRouteError } from "@remix-run/react";
import type { LinksFunction, MetaFunction } from "@remix-run/node";
import type { ReactNode } from "react";
import mantineStyles from "@mantine/core/styles.css?url";
import appStyles from "./styles.css?url";

const fontFamily = '"Segoe UI", system-ui, sans-serif';
const theme = createTheme({
  primaryColor: "violet",
  primaryShade: { light: 6, dark: 5 },
  colors: {
    dark: ["#f1edf6", "#d4cbdf", "#b3a9c4", "#9284a5", "#6d607e", "#4c405b", "#2c2438", "#211b2c", "#191423", "#130f1b"],
  },
  defaultRadius: "md",
  fontFamily,
  headings: { fontFamily },
});

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: mantineStyles },
  { rel: "stylesheet", href: appStyles },
];

export const meta: MetaFunction = () => [
  { title: "LittleSlime Characters" },
  { name: "description", content: "A local character sheet and inventory for tabletop RPGs." },
];

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-mantine-color-scheme="dark">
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
        <Title order={1}>{missing ? "Page unavailable" : "Could not open LittleSlime Characters"}</Title>
        <Text>{missing ? "Return to your character sheet." : "Reload the app. Check the terminal for details if the problem continues."}</Text>
        <Button component="a" href="/">Open character sheet</Button>
      </Stack>
    </Container>
  );
}
