# Install on bit_bastion at /etc/nginx/sites-available/at.stevanfreeborn.com
# Then:
#   sudo ln -s /etc/nginx/sites-available/at.stevanfreeborn.com /etc/nginx/sites-enabled/
#   sudo nginx -t && sudo systemctl reload nginx
#   sudo certbot --nginx -d at.stevanfreeborn.com

server {
    listen 80;
    listen [::]:80;
    server_name at.stevanfreeborn.com;

    location / {
        proxy_pass http://127.0.0.1:5201;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        # Cloudflare is the only ingress. Hand the real client address to the app
        # so forwarded headers and rate-limit partitions use the visitor's IP.
        proxy_set_header X-Real-IP $http_cf_connecting_ip;
        proxy_set_header X-Forwarded-For $http_cf_connecting_ip;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
