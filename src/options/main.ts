import { createApp } from 'vue'
import { createPinia, getActivePinia } from 'pinia'
// Named imports (NOT the default `Antd` barrel object) so the bundler can
// tree-shake the ~80 unused component families — the default import pulled
// the whole library (~1.2 MB minified) into vendor-antd.
import {
  Alert,
  Button,
  Checkbox,
  ConfigProvider,
  Divider,
  Drawer,
  Dropdown,
  Empty,
  Input,
  InputNumber,
  Modal,
  Popover,
  Radio,
  Segmented,
  Select,
  Spin,
  Switch,
  Tabs,
  Tag,
  Tooltip,
  Tree,
  Upload
} from 'ant-design-vue'
import 'ant-design-vue/dist/reset.css'
import './theme.css'
import App from './App.vue'
import { useSettingsStore, applyTheme } from '@/stores/settings'

const app = createApp(App)
app.use(createPinia())
// Each install() registers its component family (Tabs+TabPane,
// Radio+Group+Button, Select+Option, …) — exactly what app.use(Antd) did
// for the subset the templates actually reference.
for (const c of [Alert, Button, Checkbox, ConfigProvider, Divider, Drawer, Dropdown, Empty, Input, InputNumber, Modal, Popover, Radio, Segmented, Select, Spin, Switch, Tabs, Tag, Tooltip, Tree, Upload]) {
  app.use(c)
}
app.mount('#app')

// Apply the persisted theme as early as possible so first paint matches
// what the user picked last session.
const settings = useSettingsStore()
applyTheme(settings.theme)

// Expose Pinia so e2e tests can drive store state without bouncing through
// the UI. Available in all builds — the dist/ build is production-optimised
// but has no devtools hooks, so tests need this handle to seed state.
;(window as any).__pinia = getActivePinia()

// Also expose the OpenAPI export function for direct test access.
// (exportOpenApi is used by the ExportModal's computed preview.)
import { exportOpenApi } from '@/core/openapi/export'
;(window as any).__exportOpenApi = exportOpenApi