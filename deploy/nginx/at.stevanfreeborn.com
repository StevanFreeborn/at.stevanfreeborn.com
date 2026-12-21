# Install on bit_bastion at /etc/nginx/sites-available/at.stevanfreeborn.com
# Then:
#   sudo ln -s /etc/nginx/sites-available/at.stevanfreeborn.com /etc/nginx/sites-enabled/
#   sudo nginx -t && sudo systemctl reload nginx
#   sudo certbot --nginx -d at.stevanfreeborn.com

server {
    listen 80;
    listen [::]:80;
    server_name at.stevanfreeborn.com;

    root /var/www/at.stevanfreeborn.com;
    index index.html;

    location / {
        try_files $uri $uri/ =404;
    }

    location = /index.html {
        expires -1;
    }

    location ~* \.(?:js|css|woff2)$ {
        expires 5m;
    }
}
