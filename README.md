# StockFlow – Inventory & Procurement Management System

StockFlow is a containerized full-stack inventory and procurement
management system designed to streamline inventory operations,
supplier management, purchasing, and business analytics.

The project demonstrates modern full-stack development,
Docker containerization, microservice-style architecture,
database management, caching, reverse proxy configuration,
and CI automation.

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | Next.js, React |
| Backend | Node.js, Express.js |
| Database | PostgreSQL 16 |
| Cache | Redis |
| Reverse Proxy | Nginx |
| Containerization | Docker |
| Orchestration | Docker Compose |
| Authentication | JWT, bcrypt |
| Visualization | Recharts |
| Automation | PowerShell |
| Version Control | Git and GitHub |
| Continuous Integration | GitHub Actions |

## System Architecture

```mermaid
flowchart TD
    U[User Browser] --> N[Nginx - Port 8080]
    N --> F[Next.js Frontend - Port 3000]
    N --> B[Express Backend - Port 5000]
    B --> P[(PostgreSQL Database)]
    B --> R[(Redis Cache)]
    P --> V[Persistent Database Volume]
    R --> C[Persistent Redis Volume]
```

## Core Features

### Inventory Management

- Product management
- Product categorization
- Stock quantity monitoring
- Low-stock identification
- Inventory valuation
- Stock movement tracking

### Procurement Management

- Supplier management
- Purchase order creation
- Purchase order confirmation
- Partial and full goods receiving
- Purchase order status tracking
- Procurement analytics
- Supplier performance monitoring

### Business Analytics

- Inventory dashboard
- Stock distribution analysis
- Product performance reports
- Procurement trends
- Pending delivery monitoring
- CSV report exports

### Authentication and Authorization

- JWT-based authentication
- Password hashing using bcrypt
- Administrator and staff roles
- Protected API endpoints
- User account management
- Audit logging

### DevOps and Infrastructure

- Multi-container Docker architecture
- Docker Compose orchestration
- Persistent database storage
- Redis caching
- Nginx reverse proxy
- Container health checks
- Environment-based configuration
- Database backup and restore scripts
- Automated smoke tests
- GitHub Actions CI workflow

## Project Structure

```text
docker-project-1/
|
|-- .github/
|   `-- workflows/
|       `-- ci.yml
|
|-- stockflow/
|   |-- frontend/
|   |-- backend/
|   |-- database/
|   |   |-- init.sql
|   |   `-- migrations/
|   |-- nginx/
|   |-- scripts/
|   |-- .env.example
|   |-- docker-compose.yml
|   |-- docker-compose.env.yml
|   `-- docker-compose.health.yml
|
|-- .gitignore
`-- README.md
```

## Docker Services

| Service | Container | Port |
|---|---|---|
| Frontend | stockflow-frontend | 3000 |
| Backend | stockflow-backend | 5000 |
| Database | stockflow-database | 5432 |
| Redis | stockflow-redis | 6379 (internal) |
| Nginx | stockflow-nginx | 8080 |

## Getting Started

### Prerequisites

- Docker Desktop
- Docker Compose
- Git
- PowerShell
- Visual Studio Code (optional)

### Clone the Repository

```bash
git clone https://github.com/HashanVG/docker-project-1.git
cd docker-project-1/stockflow
```

### Configure Environment Variables

```powershell
Copy-Item .env.example .env
```

Update the `.env` file with appropriate database credentials
and a strong JWT secret before starting the application.

Never commit actual environment credentials to GitHub.

### Configure Docker Compose

```powershell
$env:COMPOSE_FILE = "docker-compose.yml;docker-compose.health.yml;docker-compose.env.yml"
```

### Build and Start the Application

```powershell
docker compose up -d --build
```

### Database Initialization

For a fresh installation, ensure that the required database
tables, migrations, and initial user accounts are configured.

Database initialization and migration completeness should
be verified before using the application.

### Access the Application

Open the following URL in your browser:

http://localhost:8080

## Docker Management Commands

### View Running Containers

```powershell
docker compose ps
```

### View Container Logs

```powershell
docker compose logs -f
```

### Restart Services

```powershell
docker compose restart
```

### Stop Services

```powershell
docker compose stop
```

### Start Existing Services

```powershell
docker compose start
```

Avoid using `docker compose down -v` unless permanent
database volume deletion is intended.

## Application Pages

| Page | Route |
|---|---|
| Login | /login |
| Inventory Dashboard | / |
| Inventory Analytics | /analytics |
| Stock Movements | /stock-movements |
| Suppliers | /suppliers |
| Purchase Orders | /purchase-orders |
| Procurement Analytics | /procurement-analytics |
| User Management | /users |
| Audit Logs | /audit-logs |

## Health Check Endpoints

| Endpoint | Purpose |
|---|---|
| /api/health | Backend availability |
| /api/db-health | Database connectivity |
| /api/redis-health | Redis connectivity |

Example:

```powershell
Invoke-RestMethod http://localhost:8080/api/health
```

## Automation Scripts

The project includes PowerShell scripts for common
operational tasks.

| Script | Purpose |
|---|---|
| start-stockflow.ps1 | Start application services |
| stop-stockflow.ps1 | Stop application services |
| restart-stockflow.ps1 | Restart application services |
| check-health.ps1 | Check application health |
| backup-database.ps1 | Create database backups |
| restore-database.ps1 | Restore into a recovery database |

### Start the Application

```powershell
powershell -ExecutionPolicy Bypass -File scripts/start-stockflow.ps1
```

### Check Application Health

```powershell
powershell -ExecutionPolicy Bypass -File scripts/check-health.ps1
```

### Create a Database Backup

```powershell
powershell -ExecutionPolicy Bypass -File scripts/backup-database.ps1
```

### Test Database Recovery

```powershell
powershell -ExecutionPolicy Bypass -File scripts/restore-database.ps1
```

Database backups must be stored securely and excluded
from version control.

## Automated Testing

The project includes backend smoke tests using the
Node.js built-in testing framework.

```powershell
docker compose exec -T backend node --test /app/tests/smoke.test.cjs
```

The smoke test suite covers:

- Backend availability
- Database connectivity
- Redis connectivity
- Login page availability
- Invalid authentication requests
- Unauthorized API access

## Continuous Integration

GitHub Actions is configured to perform automated
validation of the project, including:

- Dependency installation
- Backend syntax validation
- Frontend production build
- Docker image build validation

## Security Considerations

The application incorporates:

- Password hashing
- JWT authentication
- Role-based access control
- Protected API routes
- Environment variable configuration
- Git exclusion rules for sensitive files
- Database transaction handling
- Audit logging

Additional security testing and production hardening
are required before public deployment.

## Future Improvements

- Cloud deployment using AWS
- HTTPS and SSL configuration
- Automated CI/CD deployment
- Prometheus and Grafana monitoring
- Centralized logging
- Kubernetes orchestration
- Comprehensive integration testing
- Advanced disaster recovery
- Verification of duplicate-request protection

## Learning Objectives

This project demonstrates practical experience in:

- Full-stack web application development
- REST API development
- Relational database design
- Docker image creation
- Container networking
- Docker volume management
- Reverse proxy configuration
- Application caching
- Authentication and authorization
- Infrastructure automation
- Continuous integration

## Author

Developed by HashanVG

GitHub: https://github.com/HashanVG

## Project Status

Development version – final testing, security verification,
and release preparation in progress.