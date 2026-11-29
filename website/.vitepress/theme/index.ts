import DefaultTheme from 'vitepress/theme'
import Screenshot from './Screenshot.vue'
import Layout from './Layout.vue'
import './style.css'

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }) {
    app.component('Screenshot', Screenshot)
  }
}
