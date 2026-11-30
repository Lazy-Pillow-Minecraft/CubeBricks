import DefaultTheme from 'vitepress/theme'
import Screenshot from './Screenshot.vue'
import Layout from './Layout.vue'
import ProductHome from './ProductHome.vue'
import WorkflowComparison from './WorkflowComparison.vue'
import DownloadPanel from './DownloadPanel.vue'
import ReleaseTimeline from './ReleaseTimeline.vue'
import './style.css'

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }) {
    app.component('Screenshot', Screenshot)
    app.component('ProductHome', ProductHome)
    app.component('WorkflowComparison', WorkflowComparison)
    app.component('DownloadPanel', DownloadPanel)
    app.component('ReleaseTimeline', ReleaseTimeline)
  }
}
