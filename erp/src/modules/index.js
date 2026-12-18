// Every department module, in menu order. A module plugs into the kernel registries (see MODULES.md and core.js).
import sales from "./sales.js";
import clients from "./clients.js";
import marketing from "./marketing.js";
import accounts from "./accounts.js";
import hr from "./hr.js";
import vault from "./vault.js";
import books from "./books.js";
import reminders from "./reminders.js";
import subscriptions from "./subscriptions.js";
import whatsapp from "./whatsapp.js";
import dataImport from "./import.js";
import annual from "./annual.js";
export const MODULES = [sales, clients, marketing, accounts, books, hr, vault, reminders, subscriptions, whatsapp, dataImport, annual];
