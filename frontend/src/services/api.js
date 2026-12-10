import axios from 'axios'
import { clearPdvData } from './clearPdvData.js'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('zapcakes_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('zapcakes_token')
      localStorage.removeItem('zapcakes_user')
      clearPdvData()
      window.location.href = '/login'
    }
    return Promise.reject(error)
  }
)

export default api
