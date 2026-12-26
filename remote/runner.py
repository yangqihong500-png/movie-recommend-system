from __future__ import print_function
import fcntl
import json
import os
import signal
import subprocess
import sys
import threading

payload = json.load(sys.stdin)
user_id = int(payload['userId'])
job_id = int(payload['jobId'])
if user_id < 100001 or job_id < 1:
    sys.exit('Invalid identifiers')

home_dir = os.path.expanduser('~')
app_dir = os.environ.get('REMOTE_APP_DIR', os.path.join(home_dir, 'course-design', 'movie-web'))
java_home = os.environ.get('JAVA_HOME', '/usr/java/jdk1.8.0_271')
hadoop_home = os.environ.get('HADOOP_HOME', os.path.join(home_dir, 'hadoop-3.1.3'))
spark_home = os.environ.get('SPARK_HOME', os.path.join(home_dir, 'spark'))
mysql_jar = os.environ.get(
    'MYSQL_CONNECTOR_JAR',
    os.path.join(home_dir, 'course-design', 'kettle', 'data-integration', 'lib', 'mysql-connector-java-5.1.49.jar'),
)

lock = open(os.path.join(app_dir, 'spark.lock'), 'w')
fcntl.flock(lock, fcntl.LOCK_EX)
environment = os.environ.copy()
environment.update({
    'JAVA_HOME': java_home,
    'HADOOP_HOME': hadoop_home,
    'HADOOP_CONF_DIR': os.path.join(hadoop_home, 'etc', 'hadoop'),
    'SPARK_HOME': spark_home,
    'SPARK_CONF_DIR': os.path.join(spark_home, 'conf'),
    'MOVIE_DB_USER': payload['user'],
    'MOVIE_DB_PASSWORD': payload['password'],
    'MOVIE_DB_NAME': payload['database'],
})
environment['PATH'] = environment['JAVA_HOME'] + '/bin:' + environment['HADOOP_HOME'] + '/bin:' + environment.get('PATH', '')

if subprocess.call(['timeout', '20s', os.path.join(hadoop_home, 'bin', 'hdfs'), 'dfs', '-test', '-e', '/course-design/raw/movielens/ratings.csv'], env=environment) != 0:
    sys.exit('HDFS_UNAVAILABLE')

command = [
    os.path.join(spark_home, 'bin', 'spark-submit'), '--class', 'com.octave.PersonalRecommendation',
    '--master', 'local[1]', '--driver-memory', '512m',
    '--conf', 'spark.sql.shuffle.partitions=2', '--conf', 'spark.default.parallelism=2',
    '--conf', 'spark.driver.maxResultSize=64m', '--conf', 'spark.ui.enabled=false',
    '--conf', 'spark.sql.adaptive.enabled=false',
    '--jars', mysql_jar,
    os.path.join(app_dir, 'movie-als-1.0.jar'), str(user_id), str(job_id),
]
process = subprocess.Popen(command, env=environment, preexec_fn=os.setsid)

def terminate():
    try:
        os.killpg(process.pid, signal.SIGTERM)
    except OSError:
        pass

timer = threading.Timer(840, terminate)
timer.start()
try:
    sys.exit(process.wait())
finally:
    timer.cancel()
