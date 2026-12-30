# Triển khai miễn phí: Oracle Always Free + Docker + Cloudflare Tunnel

```
Người dùng ──HTTPS/WSS──> Cloudflare (api.tenmien.com)
                              │  (Tunnel, không cần mở port)
                              ▼
                 Máy ảo Oracle: [cloudflared] ──> [api :3000]
                                                     │
                                       MongoDB Atlas ┘  + Cloudinary
```

Chi phí: 0đ. Cần: một domain đã thêm vào Cloudflare (gói Free).

---

## 1. MongoDB Atlas (free M0)

1. Vào https://cloud.mongodb.com → tạo cluster **M0 Free**.
2. *Database Access* → tạo user + mật khẩu.
3. *Network Access* → thêm IP public của máy ảo Oracle (bước 2). Nếu chưa biết IP thì tạm để `0.0.0.0/0`.
4. *Connect → Drivers* → chép chuỗi `mongodb+srv://...` để làm `MONGODB_URI`.

> Nếu đang dùng Mongo ở chỗ khác, chuyển dữ liệu bằng `mongodump` rồi `mongorestore --uri "<MONGODB_URI mới>"`.

## 2. Máy ảo Oracle Always Free

1. Đăng ký https://cloud.oracle.com (cần thẻ để xác minh, không bị trừ tiền).
2. *Compute → Instances → Create*:
   - Image: **Ubuntu 22.04/24.04**
   - Shape: **VM.Standard.A1.Flex** (ARM), chọn 2 OCPU / 12 GB RAM. Hết chỗ thì dùng **VM.Standard.E2.1.Micro** (AMD, 1 GB RAM, vẫn chạy được).
   - Tải SSH key về.
3. Không cần mở thêm port nào, vì Tunnel tự kết nối ra ngoài.

SSH vào máy rồi cài Docker:

```bash
ssh -i <key> ubuntu@<IP>
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && exit   # đăng nhập lại để có quyền docker
```

Máy 1 GB RAM thì nên thêm swap trước khi build:

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 3. Cloudflare Tunnel

1. Cloudflare dashboard → **Zero Trust → Networks → Tunnels → Create a tunnel** → chọn **Cloudflared**, đặt tên (ví dụ `login-system`).
2. Ở bước cài connector, chọn **Docker** rồi chép phần token sau `--token` để làm `TUNNEL_TOKEN`.
3. Tab **Public Hostname → Add**:
   - Subdomain: `api`, Domain: `tenmien.com`
   - Service: **HTTP**, URL: **`api:3000`**. `api` là tên service trong docker-compose, không phải `localhost`.
4. WebSocket (socket.io) đã bật mặc định, không cần chỉnh.

## 4. Chạy backend

```bash
git clone git@github.com:tran-le-1808/login-system.git
cd login-system
cp .env.example .env
nano .env        # điền MONGODB_URI, JWT_*, TUNNEL_TOKEN, CLOUDINARY_*, SMTP_*, ...
docker compose up -d --build
docker compose logs -f api    # thấy "Application is running" là xong
```

Thử: `curl https://api.tenmien.com/` sẽ có phản hồi từ Nest.

Cuối cùng, ở frontend (chat-zone) đổi URL API/socket sang `https://api.tenmien.com`.

## 5. Cập nhật phiên bản mới

```bash
cd login-system
git pull
docker compose up -d --build
docker image prune -f
```

## Gỡ lỗi nhanh

| Triệu chứng | Kiểm tra |
|---|---|
| Trang báo 502 / 1033 | `docker compose ps`, api phải `healthy`. Service URL trong Tunnel phải là `api:3000`. |
| Không kết nối được Mongo | Network Access trên Atlas đã có IP của máy Oracle chưa. |
| Build bị treo hoặc bị kill | Thiếu RAM, thêm swap (bước 2). |
| Rate-limit chặn mọi người cùng lúc | Giữ `TRUST_PROXY=1` (đã đặt trong docker-compose). |
| Không gửi được mail quên mật khẩu | Kiểm tra `SMTP_*`. Gmail cần **App Password**, không dùng mật khẩu thường. |
