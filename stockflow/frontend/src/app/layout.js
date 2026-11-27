import "./globals.css";
import AuthGate from "./AuthGate";
import AppShell from "../components/AppShell";

export const metadata = {
    title: "StockFlow | Inventory Management System",
    description:
        "Professional inventory, procurement and supplier management system."
};

export default function RootLayout({ children }) {

    return (

        <html lang="en" suppressHydrationWarning>

            <body suppressHydrationWarning>

                <AuthGate>

                    <AppShell>

                        {children}

                    </AppShell>

                </AuthGate>

            </body>

        </html>

    );
}