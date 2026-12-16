// @vitest-environment happy-dom
import { createApp } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ModelComparisonView from './ModelComparisonView.vue'

vi.mock('./ModelView.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      props: { src: String, path: String, label: String },
      setup(props) {
        return () =>
          h('div', {
            'data-testid': 'model-view',
            'data-src': props.src,
            'data-path': props.path,
            'data-label': props.label
          })
      }
    })
  }
})

describe('ModelComparisonView', () => {
  let app: ReturnType<typeof createApp> | undefined
  let host: HTMLDivElement | undefined

  afterEach(() => {
    app?.unmount()
    host?.remove()
    app = undefined
    host = undefined
  })

  it('shows both model versions in labeled panes', async () => {
    host = document.createElement('div')
    document.body.append(host)
    app = createApp(ModelComparisonView, {
      original: 'data:before',
      modified: 'data:after',
      path: 'assets/character.glb'
    })
    app.mount(host)

    await vi.waitFor(() => expect(host?.querySelectorAll('[data-testid="model-view"]')).toHaveLength(2))
    const views = [...host.querySelectorAll<HTMLElement>('[data-testid="model-view"]')]
    expect(views.map((view) => [view.dataset.src, view.dataset.path, view.dataset.label])).toEqual([
      ['data:before', 'assets/character.glb', 'Before'],
      ['data:after', 'assets/character.glb', 'After']
    ])
    expect(host.querySelectorAll('.model-compare-pane')).toHaveLength(2)
  })
})
