import "./app.css";
import { mount } from "svelte";
import App from "./App.svelte";
import { bootstrap } from "./lib/core/bootstrap.svelte";

await bootstrap().catch((error) => console.error("[bootstrap] startup failed", error));

const app = mount(App, { target: document.getElementById("app")! });

export default app;
