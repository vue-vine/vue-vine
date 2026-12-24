import { defineRuntimePlugin } from 'kawapress'
import Recommend from './components/recommend.vue'
import Sponsors from './components/sponsors.vue'
import VersionTip from './components/version-tip.vue'
import './style.css'

export default defineRuntimePlugin({
  name: 'vue-vine-docs-theme',
  setup(api) {
    api.vueApp((app) => {
      app.component('Sponsors', Sponsors)
      app.component('Recommend', Recommend)
      app.component('VersionTip', VersionTip)
    })
  },
})
