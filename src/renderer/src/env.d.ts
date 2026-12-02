/// <reference types="vite/client" />
import type { Api, Events } from '../../shared/api'

declare global {
  interface Window {
    api: Api & Events
  }
}

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<object, object, unknown>
  export default component
}
